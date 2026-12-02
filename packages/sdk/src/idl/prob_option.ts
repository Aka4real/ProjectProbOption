/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/prob_option.json`.
 */
export type ProbOption = {
  "address": "8PyY684WKrUJnx4mztLt1a8PVvP23TyoCk9sbfrm65qQ",
  "metadata": {
    "name": "probOption",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "ProbOption V3.1 zero-copy prediction market options program"
  },
  "instructions": [
    {
      "name": "buyOption",
      "discriminator": [
        242,
        253,
        221,
        183,
        67,
        244,
        140,
        119
      ],
      "accounts": [
        {
          "name": "buyer",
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
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108,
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
          "name": "optionSeries",
          "writable": true
        },
        {
          "name": "positionMint",
          "writable": true
        },
        {
          "name": "buyerQuoteAta",
          "writable": true
        },
        {
          "name": "buyerPositionAta",
          "writable": true
        },
        {
          "name": "feeRecipientQuoteAta",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "qty",
          "type": "u64"
        },
        {
          "name": "maxPricePerUnit",
          "type": "u64"
        }
      ]
    },
    {
      "name": "cancelAsk",
      "discriminator": [
        223,
        192,
        40,
        224,
        144,
        138,
        62,
        13
      ],
      "accounts": [
        {
          "name": "maker",
          "writable": true,
          "signer": true
        },
        {
          "name": "optionSeries",
          "writable": true
        },
        {
          "name": "makerCollateralAta",
          "writable": true
        },
        {
          "name": "collateralVault",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "slotId",
          "type": "u64"
        }
      ]
    },
    {
      "name": "closeSeries",
      "discriminator": [
        141,
        153,
        5,
        139,
        18,
        10,
        236,
        13
      ],
      "accounts": [
        {
          "name": "closer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "docs": [
            "Used solely to validate `fee_recipient` for dust sweep; `paused` is intentionally ignored."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108,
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
          "name": "optionSeries",
          "writable": true
        },
        {
          "name": "collateralVault",
          "writable": true
        },
        {
          "name": "settlementVault",
          "writable": true
        },
        {
          "name": "feeRecipientCollateralAta",
          "writable": true
        },
        {
          "name": "feeRecipientSettlementAta",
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
      "name": "createSeries",
      "discriminator": [
        181,
        9,
        52,
        120,
        197,
        221,
        42,
        142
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
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108,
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
            "yes_mint PDA, collateral_mint == quote_mint, unresolved state, and event expiry."
          ]
        },
        {
          "name": "yesMint"
        },
        {
          "name": "quoteMint"
        },
        {
          "name": "collateralMint"
        },
        {
          "name": "settlementMint"
        },
        {
          "name": "optionSeries",
          "writable": true
        },
        {
          "name": "positionMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115,
                  105,
                  116,
                  105,
                  111,
                  110,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "optionSeries"
              }
            ]
          }
        },
        {
          "name": "collateralVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  108,
                  108,
                  97,
                  116,
                  101,
                  114,
                  97,
                  108,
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
                "path": "optionSeries"
              }
            ]
          }
        },
        {
          "name": "settlementVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  101,
                  116,
                  116,
                  108,
                  101,
                  109,
                  101,
                  110,
                  116,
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
                "path": "optionSeries"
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
          "name": "side",
          "type": "u8"
        },
        {
          "name": "strikeBps",
          "type": "u16"
        },
        {
          "name": "optionExpiryTs",
          "type": "i64"
        }
      ]
    },
    {
      "name": "exercisePhysical",
      "discriminator": [
        201,
        144,
        50,
        235,
        227,
        138,
        40,
        169
      ],
      "accounts": [
        {
          "name": "exerciser",
          "writable": true,
          "signer": true
        },
        {
          "name": "optionSeries",
          "writable": true
        },
        {
          "name": "positionMint",
          "writable": true
        },
        {
          "name": "exerciserPositionAta",
          "writable": true
        },
        {
          "name": "exerciserYesAta",
          "writable": true
        },
        {
          "name": "exerciserQuoteAta",
          "writable": true
        },
        {
          "name": "collateralVault",
          "writable": true
        },
        {
          "name": "settlementVault",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "qty",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initializeProtocol",
      "discriminator": [
        188,
        233,
        252,
        106,
        134,
        146,
        202,
        91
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
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108,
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
          "name": "buyerFeeBps",
          "type": "u16"
        },
        {
          "name": "maxNotionalPerTx",
          "type": "u64"
        },
        {
          "name": "maxOiPerSeries",
          "type": "u64"
        }
      ]
    },
    {
      "name": "postAsk",
      "discriminator": [
        128,
        252,
        28,
        198,
        3,
        208,
        70,
        24
      ],
      "accounts": [
        {
          "name": "maker",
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
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108,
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
          "name": "optionSeries",
          "writable": true
        },
        {
          "name": "makerCollateralAta",
          "writable": true
        },
        {
          "name": "collateralVault",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "qty",
          "type": "u64"
        },
        {
          "name": "pricePerUnit",
          "type": "u64"
        }
      ]
    },
    {
      "name": "settleWriter",
      "discriminator": [
        254,
        7,
        49,
        225,
        73,
        124,
        46,
        178
      ],
      "accounts": [
        {
          "name": "cranker",
          "docs": [
            "Permissionless cranker; pays tx fees only."
          ],
          "signer": true
        },
        {
          "name": "writer"
        },
        {
          "name": "optionSeries",
          "writable": true
        },
        {
          "name": "collateralVault",
          "writable": true
        },
        {
          "name": "settlementVault",
          "writable": true
        },
        {
          "name": "writerYesAta",
          "writable": true
        },
        {
          "name": "writerQuoteAta",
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
      "name": "updateProtocol",
      "discriminator": [
        206,
        25,
        218,
        114,
        109,
        41,
        74,
        173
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
                  114,
                  111,
                  116,
                  111,
                  99,
                  111,
                  108,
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
          "name": "buyerFeeBps",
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
          "name": "maxOiPerSeries",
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
    }
  ],
  "accounts": [
    {
      "name": "optionSeries",
      "discriminator": [
        133,
        216,
        220,
        240,
        189,
        120,
        149,
        116
      ]
    },
    {
      "name": "protocolConfig",
      "discriminator": [
        207,
        91,
        250,
        28,
        152,
        179,
        215,
        209
      ]
    }
  ],
  "events": [
    {
      "name": "askCancelled",
      "discriminator": [
        115,
        173,
        229,
        248,
        105,
        252,
        126,
        155
      ]
    },
    {
      "name": "askPosted",
      "discriminator": [
        41,
        181,
        65,
        73,
        229,
        245,
        240,
        2
      ]
    },
    {
      "name": "optionBought",
      "discriminator": [
        30,
        211,
        229,
        0,
        95,
        254,
        107,
        204
      ]
    },
    {
      "name": "optionExercised",
      "discriminator": [
        34,
        100,
        89,
        14,
        247,
        159,
        22,
        97
      ]
    },
    {
      "name": "protocolInitialized",
      "discriminator": [
        173,
        122,
        168,
        254,
        9,
        118,
        76,
        132
      ]
    },
    {
      "name": "protocolUpdated",
      "discriminator": [
        52,
        35,
        157,
        26,
        20,
        117,
        63,
        218
      ]
    },
    {
      "name": "seriesClosed",
      "discriminator": [
        97,
        146,
        166,
        119,
        177,
        104,
        132,
        53
      ]
    },
    {
      "name": "seriesCreated",
      "discriminator": [
        2,
        164,
        54,
        38,
        24,
        181,
        233,
        180
      ]
    },
    {
      "name": "writerSettled",
      "discriminator": [
        221,
        5,
        98,
        158,
        18,
        100,
        21,
        226
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "protocolPaused",
      "msg": "Protocol is paused for new entries (exits, exercises, and cancellations remain live)"
    },
    {
      "code": 6001,
      "name": "unauthorized",
      "msg": "Unauthorized caller"
    },
    {
      "code": 6002,
      "name": "feeTooHigh",
      "msg": "Buyer fee exceeds hard cap of 200 bps"
    },
    {
      "code": 6003,
      "name": "invalidSide",
      "msg": "Invalid option side (must be 0 = Call or 1 = Put)"
    },
    {
      "code": 6004,
      "name": "invalidStrike",
      "msg": "Strike bps must be within 100..=9900"
    },
    {
      "code": 6005,
      "name": "invalidExpiry",
      "msg": "Invalid option or event expiry timestamp"
    },
    {
      "code": 6006,
      "name": "invalidMarketOwner",
      "msg": "pm-AMM market account is not owned by the verified $PREDICT pm-AMM program"
    },
    {
      "code": 6007,
      "name": "invalidMarketAccount",
      "msg": "pm-AMM market account data is invalid or unrecognized"
    },
    {
      "code": 6008,
      "name": "marketAlreadyResolved",
      "msg": "pm-AMM market is already resolved"
    },
    {
      "code": 6009,
      "name": "invalidYesMint",
      "msg": "YES mint does not match the canonical pm-AMM PDA or market state"
    },
    {
      "code": 6010,
      "name": "invalidQuoteMint",
      "msg": "Quote mint does not match the pm-AMM market collateral mint"
    },
    {
      "code": 6011,
      "name": "invalidMintDecimals",
      "msg": "Mint decimals must equal 6"
    },
    {
      "code": 6012,
      "name": "invalidVaultMint",
      "msg": "Vault mint does not match expected collateral/settlement asset for this option side"
    },
    {
      "code": 6013,
      "name": "invalidQuantity",
      "msg": "Quantity must be greater than zero"
    },
    {
      "code": 6014,
      "name": "invalidPrice",
      "msg": "Ask price must satisfy 0 < price_per_unit < max_payout"
    },
    {
      "code": 6015,
      "name": "askBookFull",
      "msg": "Series ask orderbook is full (32 active asks)"
    },
    {
      "code": 6016,
      "name": "askNotFound",
      "msg": "Matching active ask not found or not owned by maker"
    },
    {
      "code": 6017,
      "name": "writerBookFull",
      "msg": "Series writer ledger is full (32 active writers)"
    },
    {
      "code": 6018,
      "name": "writerNotFound",
      "msg": "Writer slot not found"
    },
    {
      "code": 6019,
      "name": "notionalCapExceeded",
      "msg": "Transaction worst-case contractual liability exceeds max_notional_per_tx cap"
    },
    {
      "code": 6020,
      "name": "openInterestCapExceeded",
      "msg": "Series open interest exceeds max_oi_per_series cap"
    },
    {
      "code": 6021,
      "name": "noMatchingAsks",
      "msg": "No active asks satisfy the buyer's max_price_per_unit limit"
    },
    {
      "code": 6022,
      "name": "invalidMakerAta",
      "msg": "Missing or invalid maker quote ATA in remaining_accounts"
    },
    {
      "code": 6023,
      "name": "optionExpired",
      "msg": "Option series has expired"
    },
    {
      "code": 6024,
      "name": "optionNotExpired",
      "msg": "Option series has not expired yet"
    },
    {
      "code": 6025,
      "name": "insufficientOpenInterest",
      "msg": "Insufficient open interest to exercise requested quantity"
    },
    {
      "code": 6026,
      "name": "writerNotSettleable",
      "msg": "Writer is not yet eligible for settlement (neither expired nor 100% assigned epoch)"
    },
    {
      "code": 6027,
      "name": "activeAsksRemain",
      "msg": "Cannot close series while active asks remain"
    },
    {
      "code": 6028,
      "name": "activeWritersRemain",
      "msg": "Cannot close series while active writers remain"
    },
    {
      "code": 6029,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow or division by zero"
    }
  ],
  "types": [
    {
      "name": "askCancelled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "series",
            "type": "pubkey"
          },
          {
            "name": "maker",
            "type": "pubkey"
          },
          {
            "name": "slotId",
            "type": "u64"
          },
          {
            "name": "refundedCollateral",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "askPosted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "series",
            "type": "pubkey"
          },
          {
            "name": "maker",
            "type": "pubkey"
          },
          {
            "name": "slotId",
            "type": "u64"
          },
          {
            "name": "qty",
            "type": "u64"
          },
          {
            "name": "pricePerUnit",
            "type": "u64"
          },
          {
            "name": "lockedCollateral",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "askSlot",
      "docs": [
        "72-byte zero-copy ask slot (strictly 8-byte aligned, zero implicit padding)."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "maker",
            "type": "pubkey"
          },
          {
            "name": "pricePerUnit",
            "type": "u64"
          },
          {
            "name": "remainingQty",
            "type": "u64"
          },
          {
            "name": "lockedCollateral",
            "type": "u64"
          },
          {
            "name": "slotId",
            "type": "u64"
          },
          {
            "name": "active",
            "type": "u8"
          },
          {
            "name": "pad",
            "type": {
              "array": [
                "u8",
                7
              ]
            }
          }
        ]
      }
    },
    {
      "name": "optionBought",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "series",
            "type": "pubkey"
          },
          {
            "name": "buyer",
            "type": "pubkey"
          },
          {
            "name": "filledQty",
            "type": "u64"
          },
          {
            "name": "totalPremium",
            "type": "u64"
          },
          {
            "name": "feeUsdc",
            "type": "u64"
          },
          {
            "name": "openInterest",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "optionExercised",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "series",
            "type": "pubkey"
          },
          {
            "name": "exerciser",
            "type": "pubkey"
          },
          {
            "name": "qty",
            "type": "u64"
          },
          {
            "name": "openInterest",
            "type": "u64"
          },
          {
            "name": "assignmentProduct",
            "type": "u64"
          },
          {
            "name": "assignmentEpoch",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "optionSeries",
      "docs": [
        "4,600-byte zero-copy OptionSeries layout:",
        "192 (6 Pubkeys) + 48 (6 u64/i64) + 8 (u32 + u16 + 2*u8) + 2,304 (32*72B) + 2,048 (32*64B) = 4,600 B."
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
            "name": "positionMint",
            "type": "pubkey"
          },
          {
            "name": "collateralVault",
            "type": "pubkey"
          },
          {
            "name": "settlementVault",
            "type": "pubkey"
          },
          {
            "name": "optionExpiryTs",
            "type": "i64"
          },
          {
            "name": "eventExpiryTs",
            "type": "i64"
          },
          {
            "name": "openInterest",
            "type": "u64"
          },
          {
            "name": "unsettledAssigned",
            "type": "u64"
          },
          {
            "name": "assignmentProduct",
            "type": "u64"
          },
          {
            "name": "nextSlotId",
            "type": "u64"
          },
          {
            "name": "assignmentEpoch",
            "type": "u32"
          },
          {
            "name": "strikeBps",
            "type": "u16"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "asks",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "askSlot"
                  }
                },
                32
              ]
            }
          },
          {
            "name": "writers",
            "type": {
              "array": [
                {
                  "defined": {
                    "name": "writerSlot"
                  }
                },
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "protocolConfig",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "docs": [
              "Can ONLY toggle non-blocking pause and update caps/fees/fee_recipient.",
              "ZERO withdrawal instruction exists in the protocol."
            ],
            "type": "pubkey"
          },
          {
            "name": "feeRecipient",
            "type": "pubkey"
          },
          {
            "name": "buyerFeeBps",
            "docs": [
              "Default 50 bps; hard-capped <= 200 bps (`MAX_FEE_BPS`)."
            ],
            "type": "u16"
          },
          {
            "name": "maxNotionalPerTx",
            "docs": [
              "Worst-case contractual liability cap per tx ($25 = 25_000_000 on Mainnet; 0 = uncapped Devnet)."
            ],
            "type": "u64"
          },
          {
            "name": "maxOiPerSeries",
            "docs": [
              "Max open interest cap per series (0 = uncapped)."
            ],
            "type": "u64"
          },
          {
            "name": "paused",
            "docs": [
              "Non-blocking pause: blocks ONLY new series/asks/buys; NEVER blocks exits, exercises, or cancels."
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
      "name": "protocolInitialized",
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
            "name": "buyerFeeBps",
            "type": "u16"
          },
          {
            "name": "maxNotionalPerTx",
            "type": "u64"
          },
          {
            "name": "maxOiPerSeries",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "protocolUpdated",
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
            "name": "buyerFeeBps",
            "type": "u16"
          },
          {
            "name": "maxNotionalPerTx",
            "type": "u64"
          },
          {
            "name": "maxOiPerSeries",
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
      "name": "seriesClosed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "series",
            "type": "pubkey"
          },
          {
            "name": "closer",
            "type": "pubkey"
          },
          {
            "name": "sweptCollateralDust",
            "type": "u64"
          },
          {
            "name": "sweptSettlementDust",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "seriesCreated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "series",
            "type": "pubkey"
          },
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
            "name": "positionMint",
            "type": "pubkey"
          },
          {
            "name": "collateralVault",
            "type": "pubkey"
          },
          {
            "name": "settlementVault",
            "type": "pubkey"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "strikeBps",
            "type": "u16"
          },
          {
            "name": "optionExpiryTs",
            "type": "i64"
          },
          {
            "name": "eventExpiryTs",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "writerSettled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "series",
            "type": "pubkey"
          },
          {
            "name": "writer",
            "type": "pubkey"
          },
          {
            "name": "unassignedContracts",
            "type": "u64"
          },
          {
            "name": "assignedContracts",
            "type": "u64"
          },
          {
            "name": "collateralReturned",
            "type": "u64"
          },
          {
            "name": "settlementPaid",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "writerSlot",
      "docs": [
        "64-byte zero-copy writer slot (strictly 8-byte aligned, zero implicit padding)."
      ],
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "writer",
            "type": "pubkey"
          },
          {
            "name": "unassignedContracts",
            "type": "u64"
          },
          {
            "name": "assignedContracts",
            "type": "u64"
          },
          {
            "name": "entryProduct",
            "type": "u64"
          },
          {
            "name": "entryEpoch",
            "type": "u32"
          },
          {
            "name": "active",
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
    }
  ]
};
