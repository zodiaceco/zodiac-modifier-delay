import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

// New variables must come after every existing slot, inherited ones included.
// storageLayout is requested in scripts/compile.ts (doesn't change bytecode).
const ExpectedLayout = [
  { slot: "0", offset: 0, label: "_initialized", type: "t_bool" },
  { slot: "0", offset: 1, label: "owner", type: "t_address" },
  { slot: "1", offset: 0, label: "avatar", type: "t_address" },
  { slot: "2", offset: 0, label: "target", type: "t_address" },
  {
    slot: "3",
    offset: 0,
    label: "consumed",
    type: "t_mapping(t_address,t_mapping(t_bytes32,t_bool))",
  },
  {
    slot: "4",
    offset: 0,
    label: "modules",
    type: "t_mapping(t_address,t_address)",
  },
  { slot: "5", offset: 0, label: "txCooldown", type: "t_uint256" },
  { slot: "6", offset: 0, label: "txExpiration", type: "t_uint256" },
  { slot: "7", offset: 0, label: "txNonce", type: "t_uint256" },
  { slot: "8", offset: 0, label: "queueNonce", type: "t_uint256" },
  {
    slot: "9",
    offset: 0,
    label: "txHash",
    type: "t_mapping(t_uint256,t_bytes32)",
  },
  {
    slot: "10",
    offset: 0,
    label: "txCreatedAt",
    type: "t_mapping(t_uint256,t_uint256)",
  },
  { slot: "11", offset: 0, label: "canceller", type: "t_address" },
  { slot: "12", offset: 0, label: "executor", type: "t_address" },
];

type StorageEntry = {
  slot: string;
  offset: number;
  label: string;
  type: string;
};

describe("Storage layout", () => {
  it("keeps every existing slot and appends canceller and executor", () => {
    const buildInfo = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "..", "build", "build-info.json"),
        "utf8",
      ),
    );
    const delay = buildInfo.contracts["contracts/Delay.sol:Delay"];
    assert.ok(delay?.storageLayout, "storageLayout missing from build output");

    const actual = (delay.storageLayout.storage as StorageEntry[]).map(
      ({ slot, offset, label, type }) => ({ slot, offset, label, type }),
    );
    assert.deepEqual(actual, ExpectedLayout);
  });
});
