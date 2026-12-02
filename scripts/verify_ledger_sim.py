#!/usr/bin/env python3
"""
ProbOption V3.1 — Independent On-Chain Ledger Property Fuzzer & Solvency Verifier.

Faithfully mirrors the integer arithmetic, crystallization, partial-fill collateral
accounting, and multi-epoch reset rules of `programs/prob_option` (Section 4 of
PROBOPTION_V3_1_MASTER.md).

Stress scenarios verified:
  1. 1,000 consecutive 1-unit micro-exercises (Call & Put)
  2. Partial-fill Put asks across adversarial strikes + cancel_ask
  3. Interleaved writer merges before and after partial assignments
  4. Multi-epoch resets (100% assignment -> epoch++, new epoch writers, delayed settlement)
  5. Randomized property fuzzing (200 series x 80 ops)

Asserts at EVERY step:
  - Zero integer underflow (all vault balances and counters >= 0)
  - 100%+ asset-specific collateral proof across all 4 on-chain checks:
      1) Covered Calls:          collateral_vault (YES)  >= ask_locked_yes + live_call_oi + expired_unassigned_calls
      2) Cash-Secured Puts:      collateral_vault (USDC) >= ask_locked_usdc + (live_put_oi + expired_unassigned_puts) * K / 10000
      3) Assigned Call Proceeds: settlement_vault (USDC) >= unsettled_assigned_calls * K / 10000
      4) Assigned Put Proceeds:  settlement_vault (YES)  >= unsettled_assigned_puts
  - Clean post-expiry `close_series` sweeping only non-negative rounding dust.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from fractions import Fraction
import random


ASSIGNMENT_SCALE = 1_000_000_000_000  # 1e12
BPS_DENOM = 10_000
MAX_ASKS = 32
MAX_WRITERS = 32
CALL = 0
PUT = 1


def floor_mul_div(a: int, b: int, d: int) -> int:
    assert a >= 0 and b >= 0 and d > 0
    return (a * b) // d


def ceil_mul_div(a: int, b: int, d: int) -> int:
    assert a >= 0 and b >= 0 and d > 0
    if a == 0 or b == 0:
        return 0
    return (a * b + d - 1) // d


def required_collateral(side: int, qty: int, strike_bps: int) -> int:
    if side == CALL:
        return qty
    return ceil_mul_div(qty, strike_bps, BPS_DENOM)


def partial_fill_locked_collateral(side: int, remaining_qty: int, strike_bps: int) -> int:
    """
    Exact solvent collateral retained as refundable on a partially-filled ask.

    Theorem: for original ask qty Q = F + r locking ceil(Q*k), refunding floor(r*k)
    on cancel guarantees vault retains ceil((F+r)*k) - floor(r*k) >= ceil(F*k) >= F*k
    for all integers F, r, K.
    """
    if remaining_qty == 0:
        return 0
    if side == CALL:
        return remaining_qty
    return floor_mul_div(remaining_qty, strike_bps, BPS_DENOM)


@dataclass
class AskSlot:
    maker: str = ""
    price_per_unit: int = 0
    remaining_qty: int = 0
    locked_collateral: int = 0
    slot_id: int = 0
    active: bool = False


@dataclass
class WriterSlot:
    writer: str = ""
    unassigned_contracts: int = 0
    assigned_contracts: int = 0
    entry_product: int = ASSIGNMENT_SCALE
    entry_epoch: int = 0
    active: bool = False


def crystallize_writer(w: WriterSlot, series_prod: int, series_epoch: int) -> None:
    if not w.active or w.unassigned_contracts == 0:
        w.entry_product = series_prod
        w.entry_epoch = series_epoch
        return

    old_unassigned = w.unassigned_contracts
    if w.entry_epoch < series_epoch:
        w.assigned_contracts += old_unassigned
        w.unassigned_contracts = 0
        w.entry_epoch = series_epoch
        w.entry_product = series_prod
        return

    assert w.entry_epoch == series_epoch
    if w.entry_product > series_prod:
        remaining = floor_mul_div(old_unassigned, series_prod, w.entry_product)
        newly_assigned = floor_mul_div(old_unassigned, w.entry_product - series_prod, w.entry_product)
        assert remaining + newly_assigned <= old_unassigned, (
            f"Crystallization conservation violated: {remaining} + {newly_assigned} > {old_unassigned}"
        )
        w.unassigned_contracts = remaining
        w.assigned_contracts += newly_assigned
        w.entry_product = series_prod


@dataclass
class SeriesLedger:
    side: int
    strike_bps: int
    option_expiry_ts: int
    now_ts: int = 0
    open_interest: int = 0
    unsettled_assigned: int = 0
    assignment_product: int = ASSIGNMENT_SCALE
    assignment_epoch: int = 0
    next_slot_id: int = 1
    collateral_vault: int = 0
    settlement_vault: int = 0
    fee_recipient_dust_collat: int = 0
    fee_recipient_dust_settle: int = 0
    asks: list[AskSlot] = field(default_factory=lambda: [AskSlot() for _ in range(MAX_ASKS)])
    writers: list[WriterSlot] = field(default_factory=lambda: [WriterSlot() for _ in range(MAX_WRITERS)])

    def assert_invariants(self) -> None:
        assert self.collateral_vault >= 0, f"collateral_vault underflow: {self.collateral_vault}"
        assert self.settlement_vault >= 0, f"settlement_vault underflow: {self.settlement_vault}"
        assert self.open_interest >= 0, f"open_interest underflow: {self.open_interest}"
        assert self.unsettled_assigned >= 0, f"unsettled_assigned underflow: {self.unsettled_assigned}"

        active_ask_locked = sum(a.locked_collateral for a in self.asks if a.active)

        # Effective live unassigned contracts across writers (after virtual crystallization)
        eff_unassigned = 0
        for w in self.writers:
            if not w.active:
                continue
            if w.entry_epoch < self.assignment_epoch:
                continue
            elif w.entry_product > self.assignment_product:
                eff_unassigned += floor_mul_div(w.unassigned_contracts, self.assignment_product, w.entry_product)
            else:
                eff_unassigned += w.unassigned_contracts

        assert eff_unassigned <= self.open_interest, (
            f"Effective writer unassigned ({eff_unassigned}) exceeded OI ({self.open_interest})"
        )

        # 4 asset-specific collateral proofs (exact Fraction comparison => 100.000%+)
        strike_frac = Fraction(self.strike_bps, BPS_DENOM)
        if self.side == CALL:
            # Check 1: Covered Calls — Locked YES >= active ask YES + Outstanding Calls
            assert self.collateral_vault >= active_ask_locked + self.open_interest, (
                f"Call collateral violation: vault={self.collateral_vault} < "
                f"asks={active_ask_locked} + oi={self.open_interest}"
            )
            # Check 3: Assigned Call Proceeds — Settlement USDC >= Assigned Calls * K
            required_settle_usdc = Fraction(self.unsettled_assigned) * strike_frac
            assert Fraction(self.settlement_vault) >= required_settle_usdc, (
                f"Call settlement violation: vault={self.settlement_vault} < {float(required_settle_usdc)}"
            )
        else:
            # Check 2: Cash-Secured Puts — Locked USDC >= active ask USDC + Outstanding Puts * K
            required_put_usdc = Fraction(active_ask_locked) + Fraction(self.open_interest) * strike_frac
            assert Fraction(self.collateral_vault) >= required_put_usdc, (
                f"Put collateral violation: vault={self.collateral_vault} < {float(required_put_usdc)}"
            )
            # Check 4: Assigned Put Proceeds — Settlement YES >= Assigned Puts
            assert self.settlement_vault >= self.unsettled_assigned, (
                f"Put settlement violation: vault={self.settlement_vault} < assigned={self.unsettled_assigned}"
            )

    def post_ask(self, maker: str, qty: int, price_per_unit: int) -> int:
        assert qty > 0 and price_per_unit > 0
        slot = next((a for a in self.asks if not a.active), None)
        assert slot is not None, "Ask book full"
        collat = required_collateral(self.side, qty, self.strike_bps)
        self.collateral_vault += collat
        slot_id = self.next_slot_id
        self.next_slot_id += 1
        slot.maker = maker
        slot.price_per_unit = price_per_unit
        slot.remaining_qty = qty
        slot.locked_collateral = collat
        slot.slot_id = slot_id
        slot.active = True
        self.assert_invariants()
        return slot_id

    def cancel_ask(self, maker: str, slot_id: int) -> int:
        slot = next((a for a in self.asks if a.active and a.slot_id == slot_id), None)
        assert slot is not None and slot.maker == maker
        refund = slot.locked_collateral
        assert self.collateral_vault >= refund
        self.collateral_vault -= refund
        slot.active = False
        slot.remaining_qty = 0
        slot.locked_collateral = 0
        self.assert_invariants()
        return refund

    def _credit_writer(self, maker: str, fill_qty: int) -> None:
        slot = next((w for w in self.writers if w.active and w.writer == maker), None)
        if slot is None:
            slot = next((w for w in self.writers if not w.active), None)
            assert slot is not None, "Writer slots full"
            slot.writer = maker
            slot.unassigned_contracts = 0
            slot.assigned_contracts = 0
            slot.entry_product = self.assignment_product
            slot.entry_epoch = self.assignment_epoch
            slot.active = True
        crystallize_writer(slot, self.assignment_product, self.assignment_epoch)
        slot.unassigned_contracts += fill_qty

    def buy_option(self, qty: int, max_price_per_unit: int) -> int:
        assert qty > 0
        rem = qty
        total_filled = 0
        for _ in range(8):
            if rem == 0:
                break
            best_idx = -1
            best_price = max_price_per_unit + 1
            best_slot_id = 1 << 64
            for i, a in enumerate(self.asks):
                if a.active and a.remaining_qty > 0 and a.price_per_unit <= max_price_per_unit:
                    if (a.price_per_unit < best_price) or (
                        a.price_per_unit == best_price and a.slot_id < best_slot_id
                    ):
                        best_idx = i
                        best_price = a.price_per_unit
                        best_slot_id = a.slot_id
            if best_idx < 0:
                break
            ask = self.asks[best_idx]
            fill_qty = min(rem, ask.remaining_qty)
            new_remaining = ask.remaining_qty - fill_qty
            ask.remaining_qty = new_remaining
            if new_remaining == 0:
                ask.locked_collateral = 0
                ask.active = False
            else:
                ask.locked_collateral = partial_fill_locked_collateral(
                    self.side, new_remaining, self.strike_bps
                )
            self._credit_writer(ask.maker, fill_qty)
            self.open_interest += fill_qty
            rem -= fill_qty
            total_filled += fill_qty

        assert total_filled > 0
        self.assert_invariants()
        return total_filled

    def exercise_physical(self, qty: int) -> None:
        assert self.now_ts <= self.option_expiry_ts
        assert 0 < qty <= self.open_interest

        if self.side == CALL:
            usdc_in = ceil_mul_div(qty, self.strike_bps, BPS_DENOM)
            yes_out = qty
            assert self.collateral_vault >= yes_out, "Call exercise underflow"
            self.settlement_vault += usdc_in
            self.collateral_vault -= yes_out
        else:
            yes_in = qty
            usdc_out = floor_mul_div(qty, self.strike_bps, BPS_DENOM)
            assert self.collateral_vault >= usdc_out, "Put exercise underflow"
            self.settlement_vault += yes_in
            self.collateral_vault -= usdc_out

        old_oi = self.open_interest
        new_oi = old_oi - qty
        self.open_interest = new_oi
        self.unsettled_assigned += qty

        if new_oi == 0:
            self.assignment_epoch += 1
            self.assignment_product = ASSIGNMENT_SCALE
        else:
            self.assignment_product = floor_mul_div(self.assignment_product, new_oi, old_oi)

        self.assert_invariants()

    def settle_writer(self, writer: str) -> tuple[int, int]:
        slot = next((w for w in self.writers if w.active and w.writer == writer), None)
        assert slot is not None
        assert self.now_ts > self.option_expiry_ts or slot.entry_epoch < self.assignment_epoch

        crystallize_writer(slot, self.assignment_product, self.assignment_epoch)

        unassigned = slot.unassigned_contracts
        payable_assigned = min(slot.assigned_contracts, self.unsettled_assigned)

        if self.side == CALL:
            collat_out = unassigned
            settle_out = floor_mul_div(payable_assigned, self.strike_bps, BPS_DENOM)
        else:
            collat_out = floor_mul_div(unassigned, self.strike_bps, BPS_DENOM)
            settle_out = payable_assigned

        assert self.collateral_vault >= collat_out, (
            f"settle_writer collat underflow: vault={self.collateral_vault} < {collat_out}"
        )
        assert self.settlement_vault >= settle_out, (
            f"settle_writer settle underflow: vault={self.settlement_vault} < {settle_out}"
        )

        self.collateral_vault -= collat_out
        self.settlement_vault -= settle_out
        self.unsettled_assigned -= payable_assigned
        if self.now_ts > self.option_expiry_ts:
            # Post-expiry open_interest is expired and being released to writers
            self.open_interest = max(0, self.open_interest - unassigned)

        slot.active = False
        slot.unassigned_contracts = 0
        slot.assigned_contracts = 0
        self.assert_invariants()
        return collat_out, settle_out

    def close_series(self) -> tuple[int, int]:
        assert self.now_ts > self.option_expiry_ts
        assert not any(a.active for a in self.asks)
        assert not any(w.active for w in self.writers)
        assert self.collateral_vault >= 0 and self.settlement_vault >= 0
        dust_c = self.collateral_vault
        dust_s = self.settlement_vault
        self.fee_recipient_dust_collat += dust_c
        self.fee_recipient_dust_settle += dust_s
        self.collateral_vault = 0
        self.settlement_vault = 0
        return dust_c, dust_s


def test_1000_micro_exercises() -> dict[str, int]:
    """Scenario 1: 1,000 consecutive 1-unit micro-exercises on both Call & Put series."""
    stats = {}
    for side_name, side in [("call", CALL), ("put", PUT)]:
        s = SeriesLedger(side=side, strike_bps=6667, option_expiry_ts=1000)
        # 4 writers post asks with unequal quantities totaling 10_000 (and a large-OI case below)
        for i, qty in enumerate([1_500, 2_500, 3_000, 3_000]):
            s.post_ask(f"maker_{i}", qty, 100_000)
        s.buy_option(10_000, 200_000)

        for _ in range(1_000):
            s.exercise_physical(1)

        s.now_ts = 1001
        for i in range(4):
            s.settle_writer(f"maker_{i}")
        dust_c, dust_s = s.close_series()
        stats[f"{side_name}_dust_collat"] = dust_c
        stats[f"{side_name}_dust_settle"] = dust_s

    # Large-OI drift test (OI = 3e9 across 3 writers, 1,005 1-unit micro-exercises)
    s_big = SeriesLedger(side=CALL, strike_bps=5000, option_expiry_ts=1000)
    for i in range(3):
        s_big.post_ask(f"big_{i}", 1_000_000_000, 100_000)
    s_big.buy_option(3_000_000_000, 200_000)
    for _ in range(1_005):
        s_big.exercise_physical(1)
    s_big.now_ts = 1001
    for i in range(3):
        s_big.settle_writer(f"big_{i}")
    dc, ds = s_big.close_series()
    stats["big_oi_dust_collat"] = dc
    stats["big_oi_dust_settle"] = ds
    return stats


def test_partial_fill_put_asks() -> int:
    """Scenario 2: Adversarial partial-fill Put asks + cancel_ask + full aggregate exercise."""
    adversarial_strikes = [101, 3333, 3334, 4999, 6000, 6667, 7000, 9899]
    cases_checked = 0
    for strike in adversarial_strikes:
        s = SeriesLedger(side=PUT, strike_bps=strike, option_expiry_ts=1000)
        # Post 10 asks of qty=4 each, fill 2 from each, cancel all 10 remaining asks
        slot_ids = []
        for i in range(10):
            slot_ids.append((f"m{i}", s.post_ask(f"m{i}", 4, 50_000 + i)))
        # Fill 2 from each ask sequentially
        for i in range(10):
            s.buy_option(2, 60_000)
            s.cancel_ask(slot_ids[i][0], slot_ids[i][1])
            cases_checked += 1

        # Exercise all 20 filled Puts in ONE atomic call (tests aggregate floor(OI * K))
        s.exercise_physical(20)
        s.now_ts = 1001
        for i in range(10):
            s.settle_writer(f"m{i}")
        s.close_series()
    return cases_checked


def test_interleaved_writer_merges_and_multi_epoch() -> int:
    """Scenario 3 & 4: Interleaved writer merges + multiple 100% assignment epoch resets."""
    epochs_tested = 0
    for side in (CALL, PUT):
        s = SeriesLedger(side=side, strike_bps=5555, option_expiry_ts=1000)

        # Epoch 0: Writer A & B enter, partial exercise, Writer A adds more (crystallize + merge),
        # then full exercise triggers epoch 0 -> epoch 1.
        s.post_ask("A", 500, 100_000)
        s.post_ask("B", 500, 100_000)
        s.buy_option(1000, 100_000)
        s.exercise_physical(300)  # partial assignment inside Epoch 0

        # Interleaved merge: Writer A posts & gets filled again while partially assigned
        s.post_ask("A", 400, 100_000)
        s.buy_option(400, 100_000)
        s.exercise_physical(1100)  # 100% assignment -> assignment_epoch == 1
        assert s.assignment_epoch == 1
        epochs_tested += 1

        # Writer B settles immediately BEFORE expiry (entry_epoch 0 < 1)
        s.settle_writer("B")

        # Epoch 1: Writer A re-enters BEFORE settling Epoch 0 (merges Epoch 0 assigned + Epoch 1 unassigned)
        # and Writer C enters fresh in Epoch 1
        s.post_ask("A", 600, 100_000)
        s.post_ask("C", 600, 100_000)
        s.buy_option(1200, 100_000)
        s.exercise_physical(1200)  # 100% assignment -> assignment_epoch == 2
        assert s.assignment_epoch == 2
        epochs_tested += 1

        # Epoch 2: Writer D enters, partial exercise only, then expiry
        s.post_ask("D", 750, 100_000)
        s.buy_option(750, 100_000)
        s.exercise_physical(250)

        s.now_ts = 1001
        for w_name in ("A", "C", "D"):
            s.settle_writer(w_name)
        s.close_series()
    return epochs_tested


def test_randomized_fuzz(seed: int = 20261202, num_series: int = 200, ops_per_series: int = 80) -> int:
    """Scenario 5: Randomized property fuzzing across Call & Put series."""
    rng = random.Random(seed)
    total_ops = 0
    makers = [f"w_{i}" for i in range(12)]

    for _ in range(num_series):
        side = rng.choice([CALL, PUT])
        strike = rng.randint(100, 9900)
        s = SeriesLedger(side=side, strike_bps=strike, option_expiry_ts=1000)

        for _ in range(ops_per_series):
            action = rng.choices(
                ["post", "buy", "cancel", "exercise", "early_settle"],
                weights=[30, 30, 15, 20, 5],
            )[0]

            if action == "post" and any(not a.active for a in s.asks):
                maker = rng.choice(makers)
                qty = rng.randint(1, 50_000)
                price = rng.randint(100, 500_000)
                s.post_ask(maker, qty, price)
                total_ops += 1

            elif action == "buy":
                avail = sum(a.remaining_qty for a in s.asks if a.active)
                if avail > 0:
                    qty = rng.randint(1, min(avail, 60_000))
                    s.buy_option(qty, 1_000_000)
                    total_ops += 1

            elif action == "cancel":
                active_asks = [a for a in s.asks if a.active]
                if active_asks:
                    a = rng.choice(active_asks)
                    s.cancel_ask(a.maker, a.slot_id)
                    total_ops += 1

            elif action == "exercise" and s.open_interest > 0:
                if rng.random() < 0.15:
                    qty = s.open_interest  # trigger 100% epoch reset
                elif rng.random() < 0.35:
                    qty = 1  # micro-exercise
                else:
                    qty = rng.randint(1, s.open_interest)
                s.exercise_physical(qty)
                total_ops += 1

            elif action == "early_settle":
                eligible = [w for w in s.writers if w.active and w.entry_epoch < s.assignment_epoch]
                if eligible:
                    w = rng.choice(eligible)
                    s.settle_writer(w.writer)
                    total_ops += 1

        # Expire series, cancel remaining asks, settle all writers, close series
        s.now_ts = 1001
        for a in list(s.asks):
            if a.active:
                s.cancel_ask(a.maker, a.slot_id)
        for w in list(s.writers):
            if w.active:
                s.settle_writer(w.writer)
        s.close_series()

    return total_ops


def main() -> int:
    micro_stats = test_1000_micro_exercises()
    partial_put_cases = test_partial_fill_put_asks()
    epochs_tested = test_interleaved_writer_merges_and_multi_epoch()
    fuzz_ops = test_randomized_fuzz()

    print("=== ProbOption V3.1 Ledger Property Fuzzer & Solvency Report ===")
    print(f"1. 1,000 micro-exercises (Call/Put/Big-OI) : PASS  {micro_stats}")
    print(f"2. Adversarial partial-fill Put asks       : PASS  ({partial_put_cases} partial-fill/cancel cycles)")
    print(f"3. Interleaved merges & multi-epoch resets : PASS  ({epochs_tested} full epoch resets)")
    print(f"4. Randomized fuzz (200 series)            : PASS  ({fuzz_ops} ops, 0 underflows, 100%+ 4-check solvency)")
    print("PASS: Zero underflow and 100%+ asset-specific collateral coverage across every transition.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
