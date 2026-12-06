/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/prob_perps.json`.
 */
export type ProbPerps = {
  "address": "6paXWo4nqNMYYfQC8v7nZ9h2coE6voAsLvQxXyybuLHj",
  "metadata": {
    "name": "probPerps",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "ProbOption Resolution-Aware Event Perpetuals companion program on Spark $PREDICT pm-AMM"
  },
  "instructions": [
    {
      "name": "addMargin",
      "discriminator": [
        211,
        238,
        238,
        90,
        223,
        228,
        228,
        76
      ],
      "accounts": [
        {
          "name": "trader",
          "writable": true,
          "signer": true
        },
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "usdcVault",
          "writable": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "traderUsdcAta",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amountUsdc",
          "type": "u64"
        }
      ]
    },
    {
      "name": "closePosition",
      "discriminator": [
        123,
        134,
        81,
        0,
        49,
        68,
        98,
        98
      ],
      "accounts": [
        {
          "name": "trader",
          "writable": true,
          "signer": true
        },
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "pmAmmMarket"
        },
        {
          "name": "usdcVault",
          "writable": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "traderUsdcAta",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "qtyToClose",
          "type": "u64"
        },
        {
          "name": "limitPriceBps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "crankFunding",
      "discriminator": [
        83,
        30,
        120,
        80,
        177,
        60,
        27,
        119
      ],
      "accounts": [
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "pmAmmMarket"
        }
      ],
      "args": []
    },
    {
      "name": "createPerpMarket",
      "discriminator": [
        118,
        193,
        59,
        45,
        180,
        189,
        98,
        148
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pmAmmMarket",
          "docs": [
            "yes_mint PDA, collateral_mint == quote_mint, unresolved state, and non-zero liquidity."
          ]
        },
        {
          "name": "yesMint"
        },
        {
          "name": "quoteMint"
        },
        {
          "name": "perpMarket",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "pmAmmMarket"
              }
            ]
          }
        },
        {
          "name": "usdcVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "perpMarket"
              }
            ]
          }
        },
        {
          "name": "lpMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  108,
                  112,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "perpMarket"
              }
            ]
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "baseMaxLeverageBps",
          "type": {
            "option": "u32"
          }
        },
        {
          "name": "cutoffSecs",
          "type": {
            "option": "i64"
          }
        },
        {
          "name": "rampSecs",
          "type": {
            "option": "i64"
          }
        }
      ]
    },
    {
      "name": "depositLp",
      "discriminator": [
        83,
        107,
        16,
        26,
        26,
        20,
        130,
        56
      ],
      "accounts": [
        {
          "name": "provider",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "usdcVault",
          "writable": true
        },
        {
          "name": "lpMint",
          "writable": true
        },
        {
          "name": "providerUsdcAta",
          "writable": true
        },
        {
          "name": "providerLpAta",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "usdcAmount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initializePerpConfig",
      "discriminator": [
        94,
        198,
        176,
        253,
        47,
        208,
        5,
        188
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "feeRecipient"
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "takerFeeBps",
          "type": "u16"
        },
        {
          "name": "liqBountyBps",
          "type": "u16"
        },
        {
          "name": "maxNotionalPerTx",
          "type": "u64"
        }
      ]
    },
    {
      "name": "liquidateOrSettle",
      "discriminator": [
        39,
        117,
        139,
        179,
        78,
        141,
        64,
        170
      ],
      "accounts": [
        {
          "name": "keeper",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "pmAmmMarket"
        },
        {
          "name": "usdcVault",
          "writable": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "rentRecipient",
          "writable": true
        },
        {
          "name": "traderUsdcAta",
          "writable": true
        },
        {
          "name": "keeperUsdcAta",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "openPosition",
      "discriminator": [
        135,
        128,
        47,
        77,
        15,
        152,
        240,
        49
      ],
      "accounts": [
        {
          "name": "trader",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "pmAmmMarket"
        },
        {
          "name": "usdcVault",
          "writable": true
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "traderUsdcAta",
          "writable": true
        },
        {
          "name": "feeRecipientAta",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "side",
          "type": "u8"
        },
        {
          "name": "qty",
          "type": "u64"
        },
        {
          "name": "marginUsdc",
          "type": "u64"
        },
        {
          "name": "limitPriceBps",
          "type": "u16"
        }
      ]
    },
    {
      "name": "updatePerpConfig",
      "discriminator": [
        28,
        111,
        45,
        13,
        123,
        11,
        199,
        43
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  114,
                  112,
                  95,
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "feeRecipient",
          "type": {
            "option": "pubkey"
          }
        },
        {
          "name": "takerFeeBps",
          "type": {
            "option": "u16"
          }
        },
        {
          "name": "liqBountyBps",
          "type": {
            "option": "u16"
          }
        },
        {
          "name": "maxNotionalPerTx",
          "type": {
            "option": "u64"
          }
        },
        {
          "name": "paused",
          "type": {
            "option": "bool"
          }
        }
      ]
    },
    {
      "name": "withdrawLp",
      "discriminator": [
        225,
        221,
        45,
        211,
        49,
        60,
        51,
        163
      ],
      "accounts": [
        {
          "name": "provider",
          "writable": true,
          "signer": true
        },
        {
          "name": "perpMarket",
          "writable": true
        },
        {
          "name": "usdcVault",
          "writable": true
        },
        {
          "name": "lpMint",
          "writable": true
        },
        {
          "name": "providerUsdcAta",
          "writable": true
        },
        {
          "name": "providerLpAta",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "sharesToBurn",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "perpConfig",
      "discriminator": [
        110,
        245,
        212,
        116,
        239,
        143,
        52,
        43
      ]
    },
    {
      "name": "perpMarket",
      "discriminator": [
        10,
        223,
        12,
        44,
        107,
        245,
        55,
        247
      ]
    },
    {
      "name": "perpPosition",
      "discriminator": [
        49,
        27,
        181,
        207,
        128,
        154,
        176,
        45
      ]
    }
  ],
  "events": [
    {
      "name": "fundingCranked",
      "discriminator": [
        121,
        240,
        240,
        213,
        178,
        226,
        113,
        140
      ]
    },
    {
      "name": "lpDeposited",
      "discriminator": [
        85,
        211,
        184,
        159,
        176,
        224,
        28,
        72
      ]
    },
    {
      "name": "lpWithdrawn",
      "discriminator": [
        188,
        10,
        43,
        60,
        223,
        238,
        51,
        153
      ]
    },
    {
      "name": "marginAdded",
      "discriminator": [
        121,
        187,
        28,
        95,
        195,
        171,
        37,
        8
      ]
    },
    {
      "name": "perpConfigUpdated",
      "discriminator": [
        50,
        141,
        162,
        147,
        75,
        20,
        137,
        226
      ]
    },
    {
      "name": "perpMarketCreated",
      "discriminator": [
        156,
        220,
        158,
        192,
        118,
        228,
        151,
        240
      ]
    },
    {
      "name": "positionClosed",
      "discriminator": [
        157,
        163,
        227,
        228,
        13,
        97,
        138,
        121
      ]
    },
    {
      "name": "positionLiquidatedOrSettled",
      "discriminator": [
        99,
        204,
        244,
        190,
        235,
        197,
        206,
        206
      ]
    },
    {
      "name": "positionOpened",
      "discriminator": [
        237,
        175,
        243,
        230,
        147,
        117,
        101,
        121
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "unauthorized",
      "msg": "Unauthorized signer"
    },
    {
      "code": 6001,
      "name": "protocolPaused",
      "msg": "Protocol new entries are currently paused (exits, margin top-ups & LP withdrawals remain live)"
    },
    {
      "code": 6002,
      "name": "feeTooHigh",
      "msg": "Fee exceeds hard protocol cap"
    },
    {
      "code": 6003,
      "name": "invalidSide",
      "msg": "Invalid position side (must be 0 = Long YES or 1 = Short YES)"
    },
    {
      "code": 6004,
      "name": "invalidPmAmmMarket",
      "msg": "Invalid $PREDICT pm-AMM market account"
    },
    {
      "code": 6005,
      "name": "marketExpiredOrResolved",
      "msg": "Underlying $PREDICT market is already resolved or inside resolution cutoff"
    },
    {
      "code": 6006,
      "name": "zeroPmAmmLiquidity",
      "msg": "Underlying $PREDICT market has zero liquidity (l_zero == 0)"
    },
    {
      "code": 6007,
      "name": "invalidMintDecimals",
      "msg": "SPL mint must use 6 decimals"
    },
    {
      "code": 6008,
      "name": "invalidParams",
      "msg": "Invalid parameter configuration"
    },
    {
      "code": 6009,
      "name": "zeroAmount",
      "msg": "Amount or quantity must be greater than zero"
    },
    {
      "code": 6010,
      "name": "leverageTooHigh",
      "msg": "Requested leverage exceeds dynamic resolution-aware L_max(P, tau)"
    },
    {
      "code": 6011,
      "name": "notionalCapExceeded",
      "msg": "Order size exceeds max_notional_per_tx Beta safety cap"
    },
    {
      "code": 6012,
      "name": "slippageExceeded",
      "msg": "Slippage limit exceeded (mark price moved past limit)"
    },
    {
      "code": 6013,
      "name": "insufficientLpLiquidity",
      "msg": "Insufficient free LP pool liquidity to guarantee 100% endpoint reserve solvency"
    },
    {
      "code": 6014,
      "name": "withdrawalExceedsFreeLiquidity",
      "msg": "LP withdrawal exceeds unreserved free liquidity"
    },
    {
      "code": 6015,
      "name": "positionNotLiquidatable",
      "msg": "Position is healthy and market is before pre-resolution cutoff"
    },
    {
      "code": 6016,
      "name": "invalidCloseQty",
      "msg": "Close quantity exceeds open position quantity"
    },
    {
      "code": 6017,
      "name": "positionMismatch",
      "msg": "Position belongs to a different market or trader"
    },
    {
      "code": 6018,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow or underflow"
    }
  ],
  "types": [
    {
      "name": "fundingCranked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "indexPriceBps",
            "type": "u16"
          },
          {
            "name": "markPriceBps",
            "type": "u16"
          },
          {
            "name": "indexZTwap",
            "type": "i64"
          },
          {
            "name": "hourlyFundingBps",
            "type": "i16"
          },
          {
            "name": "longOi",
            "type": "u64"
          },
          {
            "name": "shortOi",
            "type": "u64"
          },
          {
            "name": "settledFinalBps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "lpDeposited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "provider",
            "type": "pubkey"
          },
          {
            "name": "usdcAmount",
            "type": "u64"
          },
          {
            "name": "sharesMinted",
            "type": "u64"
          },
          {
            "name": "lpEquityAfter",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "lpWithdrawn",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "provider",
            "type": "pubkey"
          },
          {
            "name": "sharesBurned",
            "type": "u64"
          },
          {
            "name": "usdcReturned",
            "type": "u64"
          },
          {
            "name": "lpEquityAfter",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "marginAdded",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "trader",
            "type": "pubkey"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "marginAdded",
            "type": "u64"
          },
          {
            "name": "newMargin",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "perpConfig",
      "docs": [
        "Global protocol configuration for ProbPerps.",
        "Admin can ONLY toggle non-blocking `paused` and update caps/fees — ZERO admin withdrawal ix exists."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "feeRecipient",
            "type": "pubkey"
          },
          {
            "name": "takerFeeBps",
            "type": "u16"
          },
          {
            "name": "liqBountyBps",
            "type": "u16"
          },
          {
            "name": "maxNotionalPerTx",
            "docs": [
              "Worst-case binary face-value notional cap per open tx ($25 = 25_000_000 on Mainnet; 0 = uncapped Devnet)."
            ],
            "type": "u64"
          },
          {
            "name": "paused",
            "docs": [
              "Blocks ONLY create_perp_market, deposit_lp, and open_position; NEVER blocks exits or withdrawals."
            ],
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "perpConfigUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "feeRecipient",
            "type": "pubkey"
          },
          {
            "name": "takerFeeBps",
            "type": "u16"
          },
          {
            "name": "liqBountyBps",
            "type": "u16"
          },
          {
            "name": "maxNotionalPerTx",
            "type": "u64"
          },
          {
            "name": "paused",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "perpMarket",
      "docs": [
        "Strictly 8-byte aligned zero-copy PerpMarket account (zero implicit padding).",
        "Stores per-market pLP equity, Gaussian-score TWAP & funding accumulators, and",
        "exact endpoint worst-case payout reserves guaranteeing 100% Zero-ADL solvency."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pmAmmMarket",
            "type": "pubkey"
          },
          {
            "name": "yesMint",
            "type": "pubkey"
          },
          {
            "name": "quoteMint",
            "type": "pubkey"
          },
          {
            "name": "usdcVault",
            "type": "pubkey"
          },
          {
            "name": "lpMint",
            "type": "pubkey"
          },
          {
            "name": "eventExpiryTs",
            "type": "i64"
          },
          {
            "name": "resolutionCutoffTs",
            "type": "i64"
          },
          {
            "name": "rampSecs",
            "type": "i64"
          },
          {
            "name": "lastFundingTs",
            "type": "i64"
          },
          {
            "name": "lastTwapTs",
            "type": "i64"
          },
          {
            "name": "indexZTwap",
            "type": "i64"
          },
          {
            "name": "longOi",
            "type": "u64"
          },
          {
            "name": "shortOi",
            "type": "u64"
          },
          {
            "name": "sumLongMargin",
            "type": "u64"
          },
          {
            "name": "sumShortMargin",
            "type": "u64"
          },
          {
            "name": "sumLongMaxProfit",
            "type": "u64"
          },
          {
            "name": "sumShortMaxProfit",
            "type": "u64"
          },
          {
            "name": "lpEquityUsdc",
            "type": "u64"
          },
          {
            "name": "totalLpShares",
            "type": "u64"
          },
          {
            "name": "cumulativeFeesToLp",
            "type": "u64"
          },
          {
            "name": "accruedFundingReserveUsdc",
            "type": "u64"
          },
          {
            "name": "cumFundingLongLo",
            "type": "u64"
          },
          {
            "name": "cumFundingLongHi",
            "type": "i64"
          },
          {
            "name": "cumFundingShortLo",
            "type": "u64"
          },
          {
            "name": "cumFundingShortHi",
            "type": "i64"
          },
          {
            "name": "baseMaxLeverageBps",
            "type": "u32"
          },
          {
            "name": "skewKZScaled",
            "type": "u32"
          },
          {
            "name": "fundingKBpsHr",
            "type": "u16"
          },
          {
            "name": "maxFundingBpsHr",
            "type": "u16"
          },
          {
            "name": "twapWindowSecs",
            "type": "u16"
          },
          {
            "name": "indexPriceBps",
            "type": "u16"
          },
          {
            "name": "markPriceBps",
            "type": "u16"
          },
          {
            "name": "settledFinalBps",
            "type": "u16"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "pad",
            "type": {
              "array": [
                "u8",
                3
              ]
            }
          }
        ]
      }
    },
    {
      "name": "perpMarketCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "pmAmmMarket",
            "type": "pubkey"
          },
          {
            "name": "quoteMint",
            "type": "pubkey"
          },
          {
            "name": "lpMint",
            "type": "pubkey"
          },
          {
            "name": "usdcVault",
            "type": "pubkey"
          },
          {
            "name": "eventExpiryTs",
            "type": "i64"
          },
          {
            "name": "resolutionCutoffTs",
            "type": "i64"
          },
          {
            "name": "initialPriceBps",
            "type": "u16"
          }
        ]
      }
    },
    {
      "name": "perpPosition",
      "docs": [
        "Per-trader, per-market, per-side isolated-margin Event Perp position PDA.",
        "Seeds: `[b\"perp_position\", perp_market, trader, &[side]]`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "trader",
            "type": "pubkey"
          },
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "qty",
            "docs": [
              "Open binary contracts (6-dp, 1_000_000 = 1 contract with $1.00 face value)."
            ],
            "type": "u64"
          },
          {
            "name": "marginUsdc",
            "docs": [
              "Isolated USDC margin posted in `usdc_vault` (6-dp)."
            ],
            "type": "u64"
          },
          {
            "name": "entryPriceBps",
            "docs": [
              "Weighted-average entry probability price in basis points [100..9900]."
            ],
            "type": "u16"
          },
          {
            "name": "maxProfitUsdc",
            "docs": [
              "Pre-reserved maximum possible profit in USDC for this position:",
              "- Long:  ceil(qty * (10_000 - entry_price_bps) / 10_000)",
              "- Short: ceil(qty * entry_price_bps / 10_000)"
            ],
            "type": "u64"
          },
          {
            "name": "entryCumFunding",
            "docs": [
              "Cumulative funding accumulator snapshot at last entry/adjustment (FUNDING_SCALE = 1e12)."
            ],
            "type": "i128"
          },
          {
            "name": "openedTs",
            "type": "i64"
          },
          {
            "name": "side",
            "docs": [
              "0 = Long YES, 1 = Short YES."
            ],
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "positionClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "trader",
            "type": "pubkey"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "qtyClosed",
            "type": "u64"
          },
          {
            "name": "exitPriceBps",
            "type": "u16"
          },
          {
            "name": "realizedPnlUsdc",
            "type": "i64"
          },
          {
            "name": "fundingSettledUsdc",
            "type": "i64"
          },
          {
            "name": "payoutUsdc",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionLiquidatedOrSettled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "trader",
            "type": "pubkey"
          },
          {
            "name": "keeper",
            "type": "pubkey"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "isCutoffSettlement",
            "type": "bool"
          },
          {
            "name": "qty",
            "type": "u64"
          },
          {
            "name": "exitPriceBps",
            "type": "u16"
          },
          {
            "name": "traderPayoutUsdc",
            "type": "u64"
          },
          {
            "name": "keeperBountyUsdc",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "positionOpened",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "perpMarket",
            "type": "pubkey"
          },
          {
            "name": "trader",
            "type": "pubkey"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "qtyAdded",
            "type": "u64"
          },
          {
            "name": "marginAdded",
            "type": "u64"
          },
          {
            "name": "entryPriceBps",
            "type": "u16"
          },
          {
            "name": "takerFeeUsdc",
            "type": "u64"
          },
          {
            "name": "jumpRiskFeeUsdc",
            "type": "u64"
          },
          {
            "name": "totalQty",
            "type": "u64"
          },
          {
            "name": "totalMargin",
            "type": "u64"
          }
        ]
      }
    }
  ]
};
