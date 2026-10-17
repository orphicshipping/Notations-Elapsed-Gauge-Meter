/** Pre-generated invented data only. Regenerate: node web/interface-model-generate.mjs */
export const INTERFACE_SCENARIO = {
  "schema": "microgauge-interface-browser-scenario/1",
  "generator": {
    "id": "interface-browser-scenario-v1",
    "seed": 1296519985,
    "algorithm": "xorshift32; shifts 13,17,5; high byte; 4 bytes",
    "sourcePath": "web/interface-model-generate.mjs",
    "sourceSha256": "95d03ba3d4d71762ceb808839078a389aa6ecd916eaa7ca01b660e03a105dd0c"
  },
  "model": {
    "id": "microgauge.synthetic-buffer-queue.v1",
    "encoding": "microgauge-json-v1",
    "inputSchema": "microgauge-simulated-interface/1",
    "reportSchema": "microgauge-simulated-report/1",
    "authority": "Invented synthetic protocol. No native GPU, ISA, MMIO, driver, firmware or timing correspondence asserted.",
    "limits": {
      "maxInputBytes": 65536,
      "maxCommands": 128,
      "maxTick": 1000000000,
      "maxBuffers": 8,
      "maxBufferBytes": 64,
      "maxTotalBufferBytes": 256,
      "maxQueuedJobs": 16,
      "maxIdentifierLength": 32
    },
    "protocol": {
      "envelopeKeys": [
        "schema",
        "traceId",
        "provenance",
        "commands"
      ],
      "provenanceKeys": [
        "kind",
        "generator",
        "assertion"
      ],
      "provenanceKind": "synthetic",
      "provenanceAssertion": "invented-command-sequence",
      "identifierPattern": "^[A-Za-z][A-Za-z0-9_-]{0,31}$",
      "objectKeys": "Every listed member required; all other members refused.",
      "integerRule": "Parsed finite safe ECMAScript integer, negative zero refused; bounds inclusive.",
      "tickRange": [
        0,
        1000000000
      ],
      "sizeAndLengthRange": [
        1,
        64
      ],
      "offsetRange": [
        0,
        64
      ],
      "writeBytesLengthRange": [
        1,
        64
      ],
      "byteRange": [
        0,
        255
      ],
      "commandCountRange": [
        0,
        128
      ],
      "rawText": "String, at most maxInputBytes code units and UTF-8 bytes; preserved unchanged.",
      "jsonGuard": "parseDocument: decoded duplicate members refused; maximum nesting 16.",
      "operationFields": {
        "allocate": [
          "op",
          "tick",
          "bufferId",
          "size"
        ],
        "write": [
          "op",
          "tick",
          "bufferId",
          "offset",
          "bytes"
        ],
        "enqueue": [
          "op",
          "tick",
          "jobId",
          "sourceId",
          "destinationId",
          "sourceOffset",
          "destinationOffset",
          "length"
        ],
        "complete": [
          "op",
          "tick",
          "jobId"
        ],
        "reset": [
          "op",
          "tick"
        ]
      }
    },
    "state": {
      "initial": {
        "epoch": 0,
        "tick": 0,
        "buffers": [],
        "queue": [],
        "usedJobIds": []
      },
      "buffers": "Sorted ASCII bufferId; each {bufferId, bytes}; bytes are zero-initialized.",
      "queue": "FIFO {jobId, sourceId, destinationId, sourceOffset, destinationOffset, length, submittedTick, bytes}; snapshot at enqueue.",
      "usedJobIds": "Sorted ASCII IDs of all accepted enqueues since reset; completed IDs retained."
    },
    "transitions": {
      "common": "First refuse TICK_REGRESSION against last accepted tick. Refusal changes no state. Accepted command sets tick. Continue after refusals.",
      "allocate": [
        "BUFFER_EXISTS",
        "BUFFER_COUNT_LIMIT",
        "BUFFER_BYTES_LIMIT",
        "Create size zero bytes."
      ],
      "write": [
        "BUFFER_UNKNOWN",
        "WRITE_OUT_OF_RANGE",
        "Replace bytes at offset."
      ],
      "enqueue": [
        "JOB_ID_REUSED",
        "SOURCE_UNKNOWN",
        "DESTINATION_UNKNOWN",
        "SOURCE_OUT_OF_RANGE",
        "DESTINATION_OUT_OF_RANGE",
        "QUEUE_LIMIT",
        "Append a source snapshot and remember ID. Later source writes do not affect it. Overlap allowed."
      ],
      "complete": [
        "If absent: JOB_ALREADY_COMPLETED for used ID, otherwise JOB_UNKNOWN.",
        "If not FIFO head: COMPLETION_OUT_OF_ORDER.",
        "Write snapshot to destination and remove head. Retain ID. Logical latency is completion tick minus submittedTick."
      ],
      "reset": "Increment epoch; clear buffers, queue and usedJobIds. Cancel pending jobs without completing them. IDs may be reused.",
      "scheduling": "Only explicit commands run; there is no asynchronous or automatic work."
    },
    "measurements": {
      "basis": "software-model-and-supplied-logical-ticks",
      "tickUnit": "logical-tick",
      "counts": "Accepted/refused commands; accepted allocation bytes, explicit write bytes, completed copy bytes, enqueues, completions, cancellations, resets.",
      "active": "Peak and final active allocated bytes and queue depth; observe initial state and every accepted transition.",
      "acceptedTickSpan": "Last accepted tick minus first accepted tick, or zero with fewer than two accepted commands.",
      "completionLatencyTicks": "Count, sum, min and max of supplied completion tick minus submittedTick. Empty min/max null.",
      "excludes": [
        "runtime",
        "wall-time",
        "native-device-timing",
        "physical-throughput",
        "hardware-qualification",
        "action-authorization"
      ]
    },
    "forensicIdentity": "SHA-256 of exact UTF-8 raw text, canonical envelope, complete canonical states, this contract and report excluding its reportSha256. No signatures/authentication."
  },
  "report": {
    "schema": "microgauge-simulated-report/1",
    "scope": "synthetic-model-only",
    "actionable": false,
    "hardwareAccess": false,
    "hardwareClaimsVerified": false,
    "nativeTiming": false,
    "status": "simulated-with-refusals",
    "notice": "Synthetic software model only. Supplied logical ticks are invented assertions, not native GPU timing. No hardware access, qualification, authenticity verification or action authorization.",
    "source": {
      "traceId": "interface-browser-fixed-v1",
      "provenance": {
        "kind": "synthetic",
        "generator": "interface-browser-scenario-v1",
        "assertion": "invented-command-sequence"
      },
      "rawText": "{\n  \"schema\": \"microgauge-simulated-interface/1\",\n  \"traceId\": \"interface-browser-fixed-v1\",\n  \"provenance\": {\n    \"kind\": \"synthetic\",\n    \"generator\": \"interface-browser-scenario-v1\",\n    \"assertion\": \"invented-command-sequence\"\n  },\n  \"commands\": [\n    {\n      \"op\": \"allocate\",\n      \"tick\": 0,\n      \"bufferId\": \"source\",\n      \"size\": 4\n    },\n    {\n      \"op\": \"allocate\",\n      \"tick\": 1,\n      \"bufferId\": \"destination\",\n      \"size\": 4\n    },\n    {\n      \"op\": \"write\",\n      \"tick\": 2,\n      \"bufferId\": \"source\",\n      \"offset\": 0,\n      \"bytes\": [\n        67,\n        87,\n        57,\n        172\n      ]\n    },\n    {\n      \"op\": \"enqueue\",\n      \"tick\": 3,\n      \"jobId\": \"copyA\",\n      \"sourceId\": \"source\",\n      \"destinationId\": \"destination\",\n      \"sourceOffset\": 0,\n      \"destinationOffset\": 0,\n      \"length\": 4\n    },\n    {\n      \"op\": \"write\",\n      \"tick\": 4,\n      \"bufferId\": \"source\",\n      \"offset\": 0,\n      \"bytes\": [\n        188,\n        168,\n        198,\n        83\n      ]\n    },\n    {\n      \"op\": \"enqueue\",\n      \"tick\": 5,\n      \"jobId\": \"copyB\",\n      \"sourceId\": \"source\",\n      \"destinationId\": \"destination\",\n      \"sourceOffset\": 0,\n      \"destinationOffset\": 2,\n      \"length\": 2\n    },\n    {\n      \"op\": \"complete\",\n      \"tick\": 6,\n      \"jobId\": \"copyB\"\n    },\n    {\n      \"op\": \"complete\",\n      \"tick\": 7,\n      \"jobId\": \"copyA\"\n    },\n    {\n      \"op\": \"complete\",\n      \"tick\": 8,\n      \"jobId\": \"copyA\"\n    },\n    {\n      \"op\": \"complete\",\n      \"tick\": 9,\n      \"jobId\": \"copyB\"\n    },\n    {\n      \"op\": \"write\",\n      \"tick\": 10,\n      \"bufferId\": \"source\",\n      \"offset\": 3,\n      \"bytes\": [\n        1,\n        2\n      ]\n    },\n    {\n      \"op\": \"enqueue\",\n      \"tick\": 11,\n      \"jobId\": \"cancelled\",\n      \"sourceId\": \"source\",\n      \"destinationId\": \"destination\",\n      \"sourceOffset\": 0,\n      \"destinationOffset\": 0,\n      \"length\": 4\n    },\n    {\n      \"op\": \"reset\",\n      \"tick\": 12\n    },\n    {\n      \"op\": \"complete\",\n      \"tick\": 13,\n      \"jobId\": \"cancelled\"\n    },\n    {\n      \"op\": \"allocate\",\n      \"tick\": 14,\n      \"bufferId\": \"afterReset\",\n      \"size\": 2\n    },\n    {\n      \"op\": \"write\",\n      \"tick\": 13,\n      \"bufferId\": \"afterReset\",\n      \"offset\": 0,\n      \"bytes\": [\n        99\n      ]\n    }\n  ]\n}\n",
      "byteLength": 2283,
      "rawTextSha256": "c7924dbf8cc70b728014e2724dad36921e402ff7e3028e54abb0596affb42e86",
      "contentSha256": "275b69c2b012daf522f1bd40b5a188c1eb2e70de2b6a768df4fd8d418e0c2ff3"
    },
    "model": {
      "id": "microgauge.synthetic-buffer-queue.v1",
      "contractSha256": "9a1756392b8bb821da774b02c91e9dfc1bdb68b0f22be7b975174363b25bb7e5"
    },
    "initialStateSha256": "9e53c5d6df3019a451b740b9bffc4eb53debf603c12817250bf99268f442fb11",
    "finalStateSha256": "cca62094681ce558186ed924c6769cb34fccd43c7c2730af58d915ec8905ab34",
    "finalState": {
      "epoch": 1,
      "tick": 14,
      "buffers": [
        {
          "bufferId": "afterReset",
          "bytes": [
            0,
            0
          ]
        }
      ],
      "queue": [],
      "usedJobIds": []
    },
    "events": [
      {
        "index": 0,
        "command": {
          "op": "allocate",
          "tick": 0,
          "bufferId": "source",
          "size": 4
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "9e53c5d6df3019a451b740b9bffc4eb53debf603c12817250bf99268f442fb11",
        "afterStateSha256": "299129330034f6b8d45967bc6618e66f22f73faab5404411d7e9e7e3440e139e",
        "effects": {
          "allocatedBytes": 4
        }
      },
      {
        "index": 1,
        "command": {
          "op": "allocate",
          "tick": 1,
          "bufferId": "destination",
          "size": 4
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "299129330034f6b8d45967bc6618e66f22f73faab5404411d7e9e7e3440e139e",
        "afterStateSha256": "9151e05458f399efba3b36445ede4098e40d1d048ddfe5f9ec3cf03613948373",
        "effects": {
          "allocatedBytes": 4
        }
      },
      {
        "index": 2,
        "command": {
          "op": "write",
          "tick": 2,
          "bufferId": "source",
          "offset": 0,
          "bytes": [
            67,
            87,
            57,
            172
          ]
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "9151e05458f399efba3b36445ede4098e40d1d048ddfe5f9ec3cf03613948373",
        "afterStateSha256": "9393a26f3bc2e1695092f1f5f4d1342849426bea2e08df08e6dc2b738a26fd44",
        "effects": {
          "writtenBytes": 4
        }
      },
      {
        "index": 3,
        "command": {
          "op": "enqueue",
          "tick": 3,
          "jobId": "copyA",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 0,
          "length": 4
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "9393a26f3bc2e1695092f1f5f4d1342849426bea2e08df08e6dc2b738a26fd44",
        "afterStateSha256": "98c2d22f1f246edde04ea81bd57e3389eb502fcd4a65d4841b1865bc8ecdc009",
        "effects": {
          "snapshotBytes": 4
        }
      },
      {
        "index": 4,
        "command": {
          "op": "write",
          "tick": 4,
          "bufferId": "source",
          "offset": 0,
          "bytes": [
            188,
            168,
            198,
            83
          ]
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "98c2d22f1f246edde04ea81bd57e3389eb502fcd4a65d4841b1865bc8ecdc009",
        "afterStateSha256": "d41e309a3bc34239b4eaff16792a945fa6a469745ba905485c0974d8db790f70",
        "effects": {
          "writtenBytes": 4
        }
      },
      {
        "index": 5,
        "command": {
          "op": "enqueue",
          "tick": 5,
          "jobId": "copyB",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 2,
          "length": 2
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "d41e309a3bc34239b4eaff16792a945fa6a469745ba905485c0974d8db790f70",
        "afterStateSha256": "8d673edcbf862d906db5f60fa2042d9c0b5695a68c593bea4e11463a50803899",
        "effects": {
          "snapshotBytes": 2
        }
      },
      {
        "index": 6,
        "command": {
          "op": "complete",
          "tick": 6,
          "jobId": "copyB"
        },
        "outcome": "refused",
        "classification": "semantic-model-refusal",
        "reasonCode": "COMPLETION_OUT_OF_ORDER",
        "beforeStateSha256": "8d673edcbf862d906db5f60fa2042d9c0b5695a68c593bea4e11463a50803899",
        "afterStateSha256": "8d673edcbf862d906db5f60fa2042d9c0b5695a68c593bea4e11463a50803899",
        "effects": null
      },
      {
        "index": 7,
        "command": {
          "op": "complete",
          "tick": 7,
          "jobId": "copyA"
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "8d673edcbf862d906db5f60fa2042d9c0b5695a68c593bea4e11463a50803899",
        "afterStateSha256": "03b7dd04b846d08e089333a0e0fc4408ab1d2f3e24e95754d587651b399614cc",
        "effects": {
          "copiedBytes": 4,
          "queueLatencyTicks": 4
        }
      },
      {
        "index": 8,
        "command": {
          "op": "complete",
          "tick": 8,
          "jobId": "copyA"
        },
        "outcome": "refused",
        "classification": "semantic-model-refusal",
        "reasonCode": "JOB_ALREADY_COMPLETED",
        "beforeStateSha256": "03b7dd04b846d08e089333a0e0fc4408ab1d2f3e24e95754d587651b399614cc",
        "afterStateSha256": "03b7dd04b846d08e089333a0e0fc4408ab1d2f3e24e95754d587651b399614cc",
        "effects": null
      },
      {
        "index": 9,
        "command": {
          "op": "complete",
          "tick": 9,
          "jobId": "copyB"
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "03b7dd04b846d08e089333a0e0fc4408ab1d2f3e24e95754d587651b399614cc",
        "afterStateSha256": "c662b51a751082c159ddf8f71a6e0a74c61fd56eb122dd20fd8a4bcfb3a5c69c",
        "effects": {
          "copiedBytes": 2,
          "queueLatencyTicks": 4
        }
      },
      {
        "index": 10,
        "command": {
          "op": "write",
          "tick": 10,
          "bufferId": "source",
          "offset": 3,
          "bytes": [
            1,
            2
          ]
        },
        "outcome": "refused",
        "classification": "semantic-model-refusal",
        "reasonCode": "WRITE_OUT_OF_RANGE",
        "beforeStateSha256": "c662b51a751082c159ddf8f71a6e0a74c61fd56eb122dd20fd8a4bcfb3a5c69c",
        "afterStateSha256": "c662b51a751082c159ddf8f71a6e0a74c61fd56eb122dd20fd8a4bcfb3a5c69c",
        "effects": null
      },
      {
        "index": 11,
        "command": {
          "op": "enqueue",
          "tick": 11,
          "jobId": "cancelled",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 0,
          "length": 4
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "c662b51a751082c159ddf8f71a6e0a74c61fd56eb122dd20fd8a4bcfb3a5c69c",
        "afterStateSha256": "af0a49ac78c07f0bdff17da4d20dd45351701a222214af3a130aba1ce62b9de1",
        "effects": {
          "snapshotBytes": 4
        }
      },
      {
        "index": 12,
        "command": {
          "op": "reset",
          "tick": 12
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "af0a49ac78c07f0bdff17da4d20dd45351701a222214af3a130aba1ce62b9de1",
        "afterStateSha256": "908e71af6fef1db11b4a20ce99ec943bdb02540f020c1502a67336e8984847e3",
        "effects": {
          "cancelledJobIds": [
            "cancelled"
          ],
          "releasedBytes": 8
        }
      },
      {
        "index": 13,
        "command": {
          "op": "complete",
          "tick": 13,
          "jobId": "cancelled"
        },
        "outcome": "refused",
        "classification": "semantic-model-refusal",
        "reasonCode": "JOB_UNKNOWN",
        "beforeStateSha256": "908e71af6fef1db11b4a20ce99ec943bdb02540f020c1502a67336e8984847e3",
        "afterStateSha256": "908e71af6fef1db11b4a20ce99ec943bdb02540f020c1502a67336e8984847e3",
        "effects": null
      },
      {
        "index": 14,
        "command": {
          "op": "allocate",
          "tick": 14,
          "bufferId": "afterReset",
          "size": 2
        },
        "outcome": "accepted",
        "classification": "synthetic-transition",
        "reasonCode": null,
        "beforeStateSha256": "908e71af6fef1db11b4a20ce99ec943bdb02540f020c1502a67336e8984847e3",
        "afterStateSha256": "cca62094681ce558186ed924c6769cb34fccd43c7c2730af58d915ec8905ab34",
        "effects": {
          "allocatedBytes": 2
        }
      },
      {
        "index": 15,
        "command": {
          "op": "write",
          "tick": 13,
          "bufferId": "afterReset",
          "offset": 0,
          "bytes": [
            99
          ]
        },
        "outcome": "refused",
        "classification": "semantic-model-refusal",
        "reasonCode": "TICK_REGRESSION",
        "beforeStateSha256": "cca62094681ce558186ed924c6769cb34fccd43c7c2730af58d915ec8905ab34",
        "afterStateSha256": "cca62094681ce558186ed924c6769cb34fccd43c7c2730af58d915ec8905ab34",
        "effects": null
      }
    ],
    "measurements": {
      "basis": "software-model-and-supplied-logical-ticks",
      "tickUnit": "logical-tick",
      "commands": 16,
      "accepted": 11,
      "refused": 5,
      "allocatedBytes": 10,
      "peakAllocatedBytes": 8,
      "finalAllocatedBytes": 2,
      "writtenBytes": 8,
      "copiedBytes": 6,
      "enqueuedJobs": 3,
      "completedJobs": 2,
      "cancelledJobs": 1,
      "peakQueueDepth": 2,
      "finalQueueDepth": 0,
      "resets": 1,
      "acceptedTickSpan": 14,
      "completionLatencyTicks": {
        "count": 2,
        "sum": 8,
        "min": 4,
        "max": 4
      }
    },
    "reportSha256": "30c8a35748be4d5c13d16fd7472e1875ee18617f06f0908ecf5a706e3df57251"
  },
  "states": [
    {
      "epoch": 0,
      "tick": 0,
      "buffers": [],
      "queue": [],
      "usedJobIds": []
    },
    {
      "epoch": 0,
      "tick": 0,
      "buffers": [
        {
          "bufferId": "source",
          "bytes": [
            0,
            0,
            0,
            0
          ]
        }
      ],
      "queue": [],
      "usedJobIds": []
    },
    {
      "epoch": 0,
      "tick": 1,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            0,
            0,
            0,
            0
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            0,
            0,
            0,
            0
          ]
        }
      ],
      "queue": [],
      "usedJobIds": []
    },
    {
      "epoch": 0,
      "tick": 2,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            0,
            0,
            0,
            0
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            67,
            87,
            57,
            172
          ]
        }
      ],
      "queue": [],
      "usedJobIds": []
    },
    {
      "epoch": 0,
      "tick": 3,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            0,
            0,
            0,
            0
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            67,
            87,
            57,
            172
          ]
        }
      ],
      "queue": [
        {
          "jobId": "copyA",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 0,
          "length": 4,
          "submittedTick": 3,
          "bytes": [
            67,
            87,
            57,
            172
          ]
        }
      ],
      "usedJobIds": [
        "copyA"
      ]
    },
    {
      "epoch": 0,
      "tick": 4,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            0,
            0,
            0,
            0
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "queue": [
        {
          "jobId": "copyA",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 0,
          "length": 4,
          "submittedTick": 3,
          "bytes": [
            67,
            87,
            57,
            172
          ]
        }
      ],
      "usedJobIds": [
        "copyA"
      ]
    },
    {
      "epoch": 0,
      "tick": 5,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            0,
            0,
            0,
            0
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "queue": [
        {
          "jobId": "copyA",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 0,
          "length": 4,
          "submittedTick": 3,
          "bytes": [
            67,
            87,
            57,
            172
          ]
        },
        {
          "jobId": "copyB",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 2,
          "length": 2,
          "submittedTick": 5,
          "bytes": [
            188,
            168
          ]
        }
      ],
      "usedJobIds": [
        "copyA",
        "copyB"
      ]
    },
    {
      "epoch": 0,
      "tick": 5,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            0,
            0,
            0,
            0
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "queue": [
        {
          "jobId": "copyA",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 0,
          "length": 4,
          "submittedTick": 3,
          "bytes": [
            67,
            87,
            57,
            172
          ]
        },
        {
          "jobId": "copyB",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 2,
          "length": 2,
          "submittedTick": 5,
          "bytes": [
            188,
            168
          ]
        }
      ],
      "usedJobIds": [
        "copyA",
        "copyB"
      ]
    },
    {
      "epoch": 0,
      "tick": 7,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            67,
            87,
            57,
            172
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "queue": [
        {
          "jobId": "copyB",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 2,
          "length": 2,
          "submittedTick": 5,
          "bytes": [
            188,
            168
          ]
        }
      ],
      "usedJobIds": [
        "copyA",
        "copyB"
      ]
    },
    {
      "epoch": 0,
      "tick": 7,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            67,
            87,
            57,
            172
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "queue": [
        {
          "jobId": "copyB",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 2,
          "length": 2,
          "submittedTick": 5,
          "bytes": [
            188,
            168
          ]
        }
      ],
      "usedJobIds": [
        "copyA",
        "copyB"
      ]
    },
    {
      "epoch": 0,
      "tick": 9,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            67,
            87,
            188,
            168
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "queue": [],
      "usedJobIds": [
        "copyA",
        "copyB"
      ]
    },
    {
      "epoch": 0,
      "tick": 9,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            67,
            87,
            188,
            168
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "queue": [],
      "usedJobIds": [
        "copyA",
        "copyB"
      ]
    },
    {
      "epoch": 0,
      "tick": 11,
      "buffers": [
        {
          "bufferId": "destination",
          "bytes": [
            67,
            87,
            188,
            168
          ]
        },
        {
          "bufferId": "source",
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "queue": [
        {
          "jobId": "cancelled",
          "sourceId": "source",
          "destinationId": "destination",
          "sourceOffset": 0,
          "destinationOffset": 0,
          "length": 4,
          "submittedTick": 11,
          "bytes": [
            188,
            168,
            198,
            83
          ]
        }
      ],
      "usedJobIds": [
        "cancelled",
        "copyA",
        "copyB"
      ]
    },
    {
      "epoch": 1,
      "tick": 12,
      "buffers": [],
      "queue": [],
      "usedJobIds": []
    },
    {
      "epoch": 1,
      "tick": 12,
      "buffers": [],
      "queue": [],
      "usedJobIds": []
    },
    {
      "epoch": 1,
      "tick": 14,
      "buffers": [
        {
          "bufferId": "afterReset",
          "bytes": [
            0,
            0
          ]
        }
      ],
      "queue": [],
      "usedJobIds": []
    },
    {
      "epoch": 1,
      "tick": 14,
      "buffers": [
        {
          "bufferId": "afterReset",
          "bytes": [
            0,
            0
          ]
        }
      ],
      "queue": [],
      "usedJobIds": []
    }
  ]
};
