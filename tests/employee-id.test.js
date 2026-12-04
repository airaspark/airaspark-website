import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { findNextEmployeeId, formatEmployeeId } from "../shared/employeeId.js";
import { allocateEmployeeId } from "../server/utils/employeeId.js";

test("employee IDs use the exact STF year and three-digit sequence format", () => {
  assert.equal(formatEmployeeId(2026, 1), "STF-2026-001");
  assert.equal(formatEmployeeId(2026, 10), "STF-2026-010");
  assert.equal(formatEmployeeId(2027, 1), "STF-2027-001");
  assert.throws(() => formatEmployeeId(2026, 1000), /sequence is exhausted/);
});

test("existing STF IDs advance the sequence and historical AS-EMP values do not get rewritten", async () => {
  const existing = new Set(["STF-2026-001", "STF-2026-002", "STF-2026-003", "AS-EMP-0001"]);
  const result = await findNextEmployeeId(2026, 1, id => existing.has(id));
  assert.deepEqual(result, { employeeId: "STF-2026-004", sequence: 4 });
  assert.ok(existing.has("AS-EMP-0001"));
});

test("concurrent transaction-style allocations produce unique sequential IDs", async () => {
  const committed = new Set();
  let currentCounter = 0;
  let transactionQueue = Promise.resolve();
  async function createEmployee() {
    const result = transactionQueue.then(async () => {
      const allocation = await findNextEmployeeId(2026, currentCounter + 1, id => committed.has(id));
      currentCounter = allocation.sequence;
      committed.add(allocation.employeeId);
      return allocation.employeeId;
    });
    transactionQueue = result.then(() => undefined, () => undefined);
    return result;
  }
  const generated = await Promise.all(Array.from({ length: 32 }, () => createEmployee()));
  assert.equal(new Set(generated).size, 32);
  assert.equal(currentCounter, 32);
  assert.equal(generated.includes("STF-2026-001"), true);
  assert.equal(generated.includes("STF-2026-032"), true);
});

test("the Firestore allocator detects legacy IDs in either field and serializes concurrent creation calls", async () => {
  const collections = new Map([["staff", new Map()], ["employees", new Map()], ["counters", new Map()]]);
  collections.get("staff").set("legacy-staff", { staffId: "STF-2026-001", name: "Legacy" });
  collections.get("employees").set("historical-as-emp", { employeeId: "AS-EMP-0001" });
  const firestore = {
    collection(name) {
      return {
        doc(id) { return { kind: "document", collection: name, id: id || `auto-${Math.random()}` }; },
        where(field, _operator, value) {
          return { kind: "query", collection: name, field, value, limit() { return this; } };
        },
      };
    },
  };
  let queue = Promise.resolve();
  let autoId = 0;
  async function create(source) {
    const operation = queue.then(async () => {
      let counterWrite;
      const pending = [];
      const transaction = {
        async get(target) {
          if (target.kind === "query") {
            const match = [...collections.get(target.collection).values()].some(record => record[target.field] === target.value);
            return { empty: !match };
          }
          const record = collections.get(target.collection).get(target.id);
          return { exists: Boolean(record), data: () => target.collection === "counters" ? (record || {}) : record };
        },
        set(ref, data) { counterWrite = { id: ref.id, data }; },
        create(ref, data) { pending.push({ collection: ref.collection, id: ref.id, data }); },
      };
      const employeeId = await allocateEmployeeId(transaction, firestore, 2026, new Date("2026-12-04T00:00:00Z"));
      const ref = firestore.collection(source).doc(source === "employees" ? employeeId : `new-staff-${++autoId}`);
      transaction.create(ref, { employeeId, ...(source === "staff" ? { staffId: employeeId } : {}) });
      if (counterWrite) collections.get("counters").set(counterWrite.id, counterWrite.data);
      for (const write of pending) collections.get(write.collection).set(write.id, write.data);
      return employeeId;
    });
    queue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  const ids = await Promise.all(Array.from({ length: 24 }, (_, index) => create(index % 2 ? "staff" : "employees")));
  assert.equal(new Set(ids).size, 24);
  assert.equal(ids.includes("STF-2026-001"), false, "legacy yearly IDs are not reused");
  assert.equal(ids.includes("STF-2026-002"), true);
  assert.equal(ids.includes("STF-2026-025"), true);
  assert.equal(collections.get("employees").get("historical-as-emp").employeeId, "AS-EMP-0001");
});

test("both backend creation paths allocate from the shared counter transaction", async () => {
  const [api, allocator, clientGenerator, oldGenerator] = await Promise.all([
    readFile(new URL("../server/api/employees.js", import.meta.url), "utf8"),
    readFile(new URL("../server/utils/employeeId.js", import.meta.url), "utf8"),
    readFile(new URL("../src/services/idGenerator.service.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/services/staffGenerator.ts", import.meta.url), "utf8"),
  ]);
  assert.equal((api.match(/allocateEmployeeId\(transaction, firestore, year, now\)/g) || []).length, 2);
  const staffCreate = api.slice(api.indexOf('router.post("/staff"'), api.indexOf('router.patch("/staff/:staffDocId"'));
  const employeeCreate = api.slice(api.indexOf('router.post("/"'), api.indexOf('router.patch("/:employeeId"'));
  assert.match(staffCreate, /randomBytes\(24\)/);
  assert.match(staffCreate, /firestore\.runTransaction[\s\S]*allocateEmployeeId[\s\S]*employeeId, staffId, firebaseUid: authUser\.uid/);
  assert.match(staffCreate, /mustChangePassword: true, credentialStatus: "temporary"/);
  assert.match(employeeCreate, /firestore\.runTransaction[\s\S]*allocateEmployeeId[\s\S]*employeeId, firebaseUid: null/);
  assert.match(allocator, /transaction\.get\(staff\.where\("staffId", "==", employeeId\)/);
  assert.match(allocator, /transaction\.get\(employees\.where\("employeeId", "==", employeeId\)/);
  assert.match(clientGenerator, /Staff employee IDs are assigned by the employee creation service/);
  assert.match(oldGenerator, /Staff employee IDs are assigned by the employee creation service/);
  assert.doesNotMatch(api, /AS-EMP-\$\{/);
});

test("staff profile edits do not overwrite the permanent employee ID", async () => {
  const api = await readFile(new URL("../server/api/employees.js", import.meta.url), "utf8");
  const patch = api.slice(api.indexOf('router.patch("/staff/:staffDocId"'), api.indexOf('router.post("/staff/:staffDocId/role"'));
  assert.match(patch, /const allowed = \["name", "email", "phone", "active", "department"\]/);
  assert.doesNotMatch(patch, /changes\.employeeId|employeeId:\s*changes/);
});
