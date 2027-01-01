import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { ADVISOR_DAILY_LIMIT, usageDay } from "@/lib/advisor/limits";
import { civilInterval } from "@/lib/time/interval";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";

const LATER = Date.now() + 7 * 24 * 60 * 60 * 1000;
const EARLIER = Date.now() - 60_000;

let testEnv: RulesTestEnvironment;

function openingData(
  slots = 2,
  taken = 0,
  endAt = LATER,
  startTime = "09:00",
  endTime = "17:00",
  date = "2026-10-27",
) {
  return {
    slots,
    taken,
    date,
    startTime,
    endTime,
    endAt,
    heldSignupId: "",
  };
}

function claimData(
  employeeId: string,
  bookings: Array<{ shiftId: string; startTime?: string; endTime?: string; date?: string }>,
) {
  return {
    employeeId,
    bookings: bookings.map((booking) => ({
      shiftId: booking.shiftId,
      date: booking.date ?? "2026-10-27",
      startTime: booking.startTime ?? "09:00",
      endTime: booking.endTime ?? "17:00",
    })),
  };
}

function selectedSignup(employeeId: string, shiftId: string) {
  return {
    shiftId,
    employeeId,
    status: "SELECTED" as const,
    selectedAt: "2026-10-26T00:00:00.000Z",
    confirmedAt: null,
  };
}

function companyData(ownerId: string, id = "co1", joinCode = "ABCDE23456") {
  return {
    id,
    ownerId,
    companyName: "North Cafe",
    managerName: "Ada",
    email: "ada@cafe.test",
    employeeCount: 5,
    shiftTemplates: [],
    setupCompletedAt: "2026-10-26T00:00:00.000Z",
    joinCode,
    joinCodeExpiresAt: LATER,
  };
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "demo-zoreva-rules",
    firestore: {
      rules: readFileSync("firestore.rules", "utf8"),
    },
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "companies/co1"), companyData("owner1"));
    await setDoc(doc(db, "companies/co2"), companyData("owner2", "co2", "ZZZZZ99999"));
    await setDoc(doc(db, "companies/co1/published/schedule"), {
      companyName: "North Cafe",
      shiftTemplates: [],
      shifts: [{ id: "shift1" }],
    });
    await setDoc(doc(db, "companies/co1/openings/shift1"), openingData());
    await setDoc(doc(db, "companies/co2/published/schedule"), {
      companyName: "South Cafe",
      shiftTemplates: [],
      shifts: [],
    });
    await setDoc(doc(db, "memberships/owner1"), {
      userId: "owner1",
      companyId: "co1",
      employeeId: "co1_owner1",
      role: "ADMIN",
    });
    await setDoc(doc(db, "memberships/owner2"), {
      userId: "owner2",
      companyId: "co2",
      employeeId: "co2_owner2",
      role: "ADMIN",
    });
    await setDoc(doc(db, "memberships/emp1"), {
      userId: "emp1",
      companyId: "co1",
      employeeId: "co1_emp1",
      role: "EMPLOYEE",
    });
    await setDoc(doc(db, "companies/co1/roster/co1_emp1"), {
      id: "co1_emp1",
      name: "Sam",
      role: "EMPLOYEE",
      companyId: "co1",
      createdAt: "2026-10-26T00:00:00.000Z",
    });
    await setDoc(doc(db, "joinCodes/ABCDE23456"), {
      companyId: "co1",
      expiresAt: LATER,
    });
    await setDoc(doc(db, "joinCodes/EXPIRED2345"), {
      companyId: "co1",
      expiresAt: EARLIER,
    });
    await setDoc(doc(db, "joinCodes/SHORT1"), {
      companyId: "co1",
      expiresAt: LATER,
    });
    await setDoc(doc(db, "companies/co1/hours/own"), {
      shiftId: "shift1",
      employeeId: "co1_emp1",
      startTime: "09:00",
      endTime: "17:00",
      note: "",
      status: "SUBMITTED",
      submittedAt: "2026-10-26T00:00:00.000Z",
    });
    await setDoc(doc(db, "companies/co1/hours/other"), {
      shiftId: "shift1",
      employeeId: "co1_other",
      startTime: "09:00",
      endTime: "17:00",
      note: "private note",
      status: "SUBMITTED",
      submittedAt: "2026-10-26T00:00:00.000Z",
    });
  });
});

test("unauthenticated clients cannot read company data or join codes", async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, "companies/co1")));
  await assertFails(getDocs(collection(db, "companies")));
  await assertFails(getDoc(doc(db, "joinCodes/ABCDE23456")));
  await assertFails(getDocs(collection(db, "joinCodes")));
  await assertFails(getDoc(doc(db, "memberships/emp1")));
  await assertFails(getDoc(doc(db, "companies/co1/published/schedule")));
});

test("employees cannot read another company or private company fields", async () => {
  const db = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  await assertFails(getDoc(doc(db, "companies/co1")));
  await assertFails(getDoc(doc(db, "companies/co2")));
  await assertFails(getDoc(doc(db, "companies/co2/published/schedule")));
  await assertSucceeds(getDoc(doc(db, "companies/co1/published/schedule")));
  await assertFails(
    setDoc(doc(db, "companies/co1/published/schedule"), {
      companyName: "Taken",
      shiftTemplates: [],
      shifts: [],
    }),
  );
});

test("managers cannot read or write another company", async () => {
  const db = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  await assertSucceeds(getDoc(doc(db, "companies/co1")));
  await assertFails(getDoc(doc(db, "companies/co2")));
  await assertFails(getDoc(doc(db, "companies/co2/published/schedule")));
  await assertFails(getDocs(collection(db, "companies")));
});

test("ownership and roles cannot be changed by the client", async () => {
  const employee = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  await assertFails(
    setDoc(doc(employee, "memberships/emp1"), {
      userId: "emp1",
      companyId: "co1",
      employeeId: "co1_emp1",
      role: "ADMIN",
    }),
  );
  await assertFails(updateDoc(doc(employee, "memberships/emp1"), { role: "ADMIN" }));

  const stranger = testEnv.authenticatedContext("stranger").firestore();
  await assertFails(
    setDoc(doc(stranger, "memberships/stranger"), {
      userId: "stranger",
      companyId: "co1",
      employeeId: "co1_stranger",
      role: "ADMIN",
    }),
  );

  const owner = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  await assertFails(setDoc(doc(owner, "companies/co1"), companyData("emp1")));
  await assertSucceeds(setDoc(doc(owner, "companies/co1"), companyData("owner1")));
});

test("employees can rename only themselves and change nothing else on the roster", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "companies/co1/roster/co1_other"), {
      id: "co1_other",
      name: "Alex",
      role: "EMPLOYEE",
      companyId: "co1",
      createdAt: "2026-10-26T00:00:00.000Z",
    });
  });
  const employee = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  await assertSucceeds(updateDoc(doc(employee, "companies/co1/roster/co1_emp1"), { name: "Samantha" }));
  await assertFails(updateDoc(doc(employee, "companies/co1/roster/co1_emp1"), { name: "" }));
  await assertFails(
    updateDoc(doc(employee, "companies/co1/roster/co1_emp1"), { name: "Sam", role: "ADMIN" }),
  );
  await assertFails(
    updateDoc(doc(employee, "companies/co1/roster/co1_emp1"), { createdAt: "2020-01-01T00:00:00.000Z" }),
  );
  await assertFails(updateDoc(doc(employee, "companies/co1/roster/co1_other"), { name: "Taken" }));

  const owner = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  await assertSucceeds(updateDoc(doc(owner, "companies/co1/roster/co1_other"), { name: "Alexis" }));
  const outsider = testEnv.authenticatedContext("owner2").firestore();
  await assertFails(updateDoc(doc(outsider, "companies/co1/roster/co1_emp1"), { name: "Nope" }));
});

test("employees can write only their own signups and hours", async () => {
  const db = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  await assertFails(
    setDoc(doc(db, "companies/co1/signups/bad"), {
      shiftId: "shift1",
      employeeId: "co1_other",
      status: "SELECTED",
      selectedAt: "2026-10-26T00:00:00.000Z",
      confirmedAt: null,
    }),
  );
  const book = writeBatch(db);
  book.update(doc(db, "companies/co1/openings/shift1"), {
    taken: 1,
    heldSignupId: "co1_emp1~shift1",
  });
  book.set(doc(db, "companies/co1/signups/co1_emp1~shift1"), selectedSignup("co1_emp1", "shift1"));
  book.set(doc(db, "companies/co1/claims/co1_emp1"), claimData("co1_emp1", [{ shiftId: "shift1" }]));
  await assertSucceeds(book.commit());
  await assertFails(getDoc(doc(db, "companies/co1/hours/other")));
  await assertSucceeds(getDoc(doc(db, "companies/co1/hours/own")));
  const ownHours = await getDocs(
    query(collection(db, "companies/co1/hours"), where("employeeId", "==", "co1_emp1")),
  );
  assert.equal(ownHours.size, 1);
  await assertFails(
    setDoc(doc(db, "companies/co1/hours/forged"), {
      shiftId: "shift1",
      employeeId: "co1_other",
      startTime: "09:00",
      endTime: "17:00",
      note: "",
      status: "SUBMITTED",
      submittedAt: "2026-10-26T00:00:00.000Z",
    }),
  );

  const owner = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  await assertSucceeds(getDoc(doc(owner, "companies/co1/hours/other")));
});

test("join codes cannot be listed, guessed when short or expired, or redeemed as manager", async () => {
  const stranger = testEnv.authenticatedContext("newhire", { email: "new@cafe.test" }).firestore();
  await assertFails(getDocs(collection(stranger, "joinCodes")));
  await assertFails(getDoc(doc(stranger, "joinCodes/SHORT1")));
  await assertFails(getDoc(doc(stranger, "joinCodes/EXPIRED2345")));
  await assertSucceeds(getDoc(doc(stranger, "joinCodes/ABCDE23456")));

  const expired = writeBatch(stranger);
  expired.set(doc(stranger, "memberships/newhire"), {
    userId: "newhire",
    companyId: "co1",
    employeeId: "co1_newhire",
    role: "EMPLOYEE",
  });
  expired.set(doc(stranger, "joinReceipts/newhire"), {
    companyId: "co1",
    code: "EXPIRED2345",
    createdAt: Date.now(),
  });
  await assertFails(expired.commit());

  const escalation = writeBatch(stranger);
  escalation.set(doc(stranger, "memberships/newhire"), {
    userId: "newhire",
    companyId: "co1",
    employeeId: "co1_newhire",
    role: "ADMIN",
  });
  escalation.set(doc(stranger, "joinReceipts/newhire"), {
    companyId: "co1",
    code: "ABCDE23456",
    createdAt: Date.now(),
  });
  await assertFails(escalation.commit());

  const join = writeBatch(stranger);
  join.set(doc(stranger, "memberships/newhire"), {
    userId: "newhire",
    companyId: "co1",
    employeeId: "co1_newhire",
    role: "EMPLOYEE",
  });
  join.set(doc(stranger, "joinReceipts/newhire"), {
    companyId: "co1",
    code: "ABCDE23456",
    createdAt: Date.now(),
  });
  join.set(doc(stranger, "companies/co1/roster/co1_newhire"), {
    id: "co1_newhire",
    name: "New Hire",
    role: "EMPLOYEE",
    companyId: "co1",
    createdAt: "2026-10-26T00:00:00.000Z",
  });
  await assertSucceeds(join.commit());

  const again = writeBatch(stranger);
  again.set(doc(stranger, "memberships/newhire"), {
    userId: "newhire",
    companyId: "co2",
    employeeId: "co2_newhire",
    role: "EMPLOYEE",
  });
  await assertFails(again.commit());
});

test("a new owner can create only their own company", async () => {
  const owner = testEnv.authenticatedContext("owner3", { email: "new@cafe.test" }).firestore();
  const stolen = writeBatch(owner);
  stolen.set(doc(owner, "companies/co9"), companyData("victim", "co9", "OWNER3CODE"));
  stolen.set(doc(owner, "memberships/owner3"), {
    userId: "owner3",
    companyId: "co9",
    employeeId: "co9_owner3",
    role: "ADMIN",
  });
  await assertFails(stolen.commit());

  const created = writeBatch(owner);
  created.set(doc(owner, "companies/co3"), companyData("owner3", "co3", "OWNER3CODE"));
  created.set(doc(owner, "memberships/owner3"), {
    userId: "owner3",
    companyId: "co3",
    employeeId: "co3_owner3",
    role: "ADMIN",
  });
  created.set(doc(owner, "companies/co3/published/schedule"), {
    companyName: "North Cafe",
    shiftTemplates: [],
    shifts: [],
  });
  created.set(doc(owner, "owners/owner3"), { companyId: "co3" });
  created.set(doc(owner, "emails/new@cafe.test"), { companyId: "co3" });
  created.set(doc(owner, "joinCodes/OWNER3CODE"), {
    companyId: "co3",
    expiresAt: LATER,
  });
  await assertSucceeds(created.commit());
});

test("a company can say what kind of venue it is", async () => {
  const owner = testEnv.authenticatedContext("owner1").firestore();
  const company = doc(owner, "companies/co1");
  await assertSucceeds(updateDoc(company, { venueType: "food-truck" }));
  await assertFails(updateDoc(company, { venueType: "<b>Bar</b>" }));
  await assertFails(updateDoc(company, { venueType: 4 }));
});

test("shift booking rules keep the last seat, block duplicates, and require a matched cancel", async () => {
  const employee = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  await assertFails(getDoc(doc(employee, "companies/co2/openings/shift1")));
  await assertFails(
    setDoc(doc(employee, "companies/co1/signups/co1_emp1~shift1"), selectedSignup("co1_emp1", "shift1")),
  );
  await assertFails(
    updateDoc(doc(employee, "companies/co1/openings/shift1"), {
      taken: 1,
      heldSignupId: "co1_emp1~shift1",
    }),
  );
  await assertFails(
    setDoc(doc(employee, "companies/co1/signups/signup_other"), selectedSignup("co1_emp1", "shift1")),
  );

  const book = writeBatch(employee);
  book.update(doc(employee, "companies/co1/openings/shift1"), {
    taken: 1,
    heldSignupId: "co1_emp1~shift1",
  });
  book.set(
    doc(employee, "companies/co1/signups/co1_emp1~shift1"),
    selectedSignup("co1_emp1", "shift1"),
  );
  book.set(
    doc(employee, "companies/co1/claims/co1_emp1"),
    claimData("co1_emp1", [{ shiftId: "shift1" }]),
  );
  await assertSucceeds(book.commit());

  const duplicate = writeBatch(employee);
  duplicate.update(doc(employee, "companies/co1/openings/shift1"), {
    taken: 2,
    heldSignupId: "co1_emp1~shift1",
  });
  duplicate.set(
    doc(employee, "companies/co1/signups/co1_emp1~shift1"),
    selectedSignup("co1_emp1", "shift1"),
  );
  await assertFails(duplicate.commit());

  await assertSucceeds(
    updateDoc(doc(employee, "companies/co1/signups/co1_emp1~shift1"), {
      status: "CONFIRMED",
      confirmedAt: "2026-10-26T01:00:00.000Z",
    }),
  );

  const owner = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  await assertFails(
    updateDoc(doc(owner, "companies/co1/openings/shift1"), { taken: 0, heldSignupId: "" }),
  );
  await assertSucceeds(
    updateDoc(doc(owner, "companies/co1/openings/shift1"), { endTime: "18:00" }),
  );
  await assertFails(
    updateDoc(doc(employee, "companies/co1/openings/shift1"), { endTime: "19:00" }),
  );

  const cancelWithoutSeat = deleteDoc(doc(employee, "companies/co1/signups/co1_emp1~shift1"));
  await assertFails(cancelWithoutSeat);

  const cancel = writeBatch(employee);
  cancel.update(doc(employee, "companies/co1/openings/shift1"), {
    taken: 0,
    heldSignupId: "co1_emp1~shift1",
  });
  cancel.delete(doc(employee, "companies/co1/signups/co1_emp1~shift1"));
  cancel.set(doc(employee, "companies/co1/claims/co1_emp1"), claimData("co1_emp1", []));
  await assertSucceeds(cancel.commit());

  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "companies/co1/openings/last"), openingData(1, 0));
    await setDoc(doc(db, "companies/co1/openings/past"), openingData(1, 0, EARLIER));
    await setDoc(doc(db, "companies/co1/openings/am"), openingData(2, 0, LATER, "09:00", "13:00"));
    await setDoc(doc(db, "companies/co1/openings/pm"), openingData(2, 0, LATER, "12:00", "16:00"));
    await setDoc(
      doc(db, "companies/co1/openings/nextday"),
      openingData(2, 0, LATER, "09:00", "12:00", "2026-10-28"),
    );
    await setDoc(doc(db, "companies/co2/openings/shift1"), openingData(1, 0));
    await setDoc(doc(db, "memberships/emp2"), {
      userId: "emp2",
      companyId: "co1",
      employeeId: "co1_emp2",
      role: "EMPLOYEE",
    });
  });

  const past = writeBatch(employee);
  past.update(doc(employee, "companies/co1/openings/past"), {
    taken: 1,
    heldSignupId: "co1_emp1~past",
  });
  past.set(doc(employee, "companies/co1/signups/co1_emp1~past"), selectedSignup("co1_emp1", "past"));
  await assertFails(past.commit());

  const otherCompany = writeBatch(employee);
  otherCompany.update(doc(employee, "companies/co2/openings/shift1"), {
    taken: 1,
    heldSignupId: "co1_emp1~shift1",
  });
  otherCompany.set(
    doc(employee, "companies/co2/signups/co1_emp1~shift1"),
    selectedSignup("co1_emp1", "shift1"),
  );
  await assertFails(otherCompany.commit());

  const first = writeBatch(employee);
  first.update(doc(employee, "companies/co1/openings/last"), {
    taken: 1,
    heldSignupId: "co1_emp1~last",
  });
  first.set(doc(employee, "companies/co1/signups/co1_emp1~last"), selectedSignup("co1_emp1", "last"));
  first.set(doc(employee, "companies/co1/claims/co1_emp1"), claimData("co1_emp1", [{ shiftId: "last" }]));
  await assertSucceeds(first.commit());

  const other = testEnv.authenticatedContext("emp2", { email: "jo@cafe.test" }).firestore();
  const stale = writeBatch(other);
  stale.update(doc(other, "companies/co1/openings/last"), {
    taken: 1,
    heldSignupId: "co1_emp2~last",
  });
  stale.set(doc(other, "companies/co1/signups/co1_emp2~last"), selectedSignup("co1_emp2", "last"));
  await assertFails(stale.commit());

  const overflow = writeBatch(other);
  overflow.update(doc(other, "companies/co1/openings/last"), {
    taken: 2,
    heldSignupId: "co1_emp2~last",
  });
  overflow.set(doc(other, "companies/co1/signups/co1_emp2~last"), selectedSignup("co1_emp2", "last"));
  await assertFails(overflow.commit());

  await assertSucceeds(setDoc(doc(owner, "companies/co1/openings/fresh"), openingData()));
  await assertFails(setDoc(doc(employee, "companies/co1/openings/stolen"), openingData()));

  const morning = writeBatch(other);
  morning.update(doc(other, "companies/co1/openings/am"), {
    taken: 1,
    heldSignupId: "co1_emp2~am",
  });
  morning.set(doc(other, "companies/co1/signups/co1_emp2~am"), selectedSignup("co1_emp2", "am"));
  morning.set(
    doc(other, "companies/co1/claims/co1_emp2"),
    claimData("co1_emp2", [{ shiftId: "am", startTime: "09:00", endTime: "13:00" }]),
  );
  await assertSucceeds(morning.commit());

  const overlap = writeBatch(other);
  overlap.update(doc(other, "companies/co1/openings/pm"), {
    taken: 1,
    heldSignupId: "co1_emp2~pm",
  });
  overlap.set(doc(other, "companies/co1/signups/co1_emp2~pm"), selectedSignup("co1_emp2", "pm"));
  overlap.set(
    doc(other, "companies/co1/claims/co1_emp2"),
    claimData("co1_emp2", [
      { shiftId: "am", startTime: "09:00", endTime: "13:00" },
      { shiftId: "pm", startTime: "12:00", endTime: "16:00" },
    ]),
  );
  await assertFails(overlap.commit());

  const later = writeBatch(other);
  later.update(doc(other, "companies/co1/openings/nextday"), {
    taken: 1,
    heldSignupId: "co1_emp2~nextday",
  });
  later.set(
    doc(other, "companies/co1/signups/co1_emp2~nextday"),
    selectedSignup("co1_emp2", "nextday"),
  );
  later.set(
    doc(other, "companies/co1/claims/co1_emp2"),
    claimData("co1_emp2", [
      { shiftId: "am", startTime: "09:00", endTime: "13:00" },
      { shiftId: "nextday", startTime: "09:00", endTime: "12:00", date: "2026-10-28" },
    ]),
  );
  await assertSucceeds(later.commit());
});

test("only a manager can read or write the draft rota", async () => {
  const employee = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  const owner = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  const signedOut = testEnv.unauthenticatedContext().firestore();

  await assertFails(getDoc(doc(signedOut, "companies/co1/drafts/rota")));
  await assertFails(getDoc(doc(employee, "companies/co1/drafts/rota")));
  await assertFails(setDoc(doc(employee, "companies/co1/drafts/rota"), { shifts: [] }));
  await assertSucceeds(
    setDoc(doc(owner, "companies/co1/drafts/rota"), {
      shifts: [{ id: "draft1", status: "draft" }],
    }),
  );
  await assertSucceeds(getDoc(doc(owner, "companies/co1/drafts/rota")));
  await assertFails(
    setDoc(doc(owner, "companies/co1/drafts/rota"), { shifts: [], note: "extra" }),
  );
  await assertFails(deleteDoc(doc(owner, "companies/co1/drafts/rota")));
});

test("availability and time off stay inside one company and one employee", async () => {
  const employee = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  const owner = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  const otherOwner = testEnv.authenticatedContext("owner2", { email: "other@cafe.test" }).firestore();
  const availability = {
    employeeId: "co1_emp1",
    kind: "recurring",
    weekday: 1,
    date: "",
    startTime: "09:00",
    endTime: "17:00",
    available: true,
    note: "",
    updatedAt: "2026-10-20T00:00:00.000Z",
  };
  const timeOff = {
    employeeId: "co1_emp1",
    startDate: "2026-11-02",
    endDate: "2026-11-02",
    startTime: "",
    endTime: "",
    reason: "Appointment",
    status: "pending",
    reviewNote: "",
    createdAt: "2026-10-20T00:00:00.000Z",
    reviewedAt: "",
  };

  await assertFails(setDoc(doc(employee, "companies/co2/availability/a1"), availability));
  await assertFails(
    setDoc(doc(employee, "companies/co1/availability/a1"), { ...availability, employeeId: "co1_other" }),
  );
  await assertSucceeds(setDoc(doc(employee, "companies/co1/availability/a1"), availability));
  await assertFails(getDoc(doc(otherOwner, "companies/co1/availability/a1")));
  await assertSucceeds(getDoc(doc(owner, "companies/co1/availability/a1")));
  await assertFails(deleteDoc(doc(owner, "companies/co1/availability/a1")));

  await assertFails(
    setDoc(doc(employee, "companies/co1/timeOff/t1"), { ...timeOff, status: "approved" }),
  );
  await assertSucceeds(setDoc(doc(employee, "companies/co1/timeOff/t1"), timeOff));
  await assertFails(
    updateDoc(doc(employee, "companies/co1/timeOff/t1"), { status: "approved", reviewedAt: "2026-10-21T00:00:00.000Z" }),
  );
  await assertFails(getDoc(doc(otherOwner, "companies/co1/timeOff/t1")));
  await assertSucceeds(
    setDoc(doc(owner, "companies/co1/timeOff/t1"), {
      ...timeOff,
      status: "approved",
      reviewedAt: "2026-10-21T00:00:00.000Z",
    }),
  );
  await assertFails(deleteDoc(doc(employee, "companies/co1/timeOff/t1")));
});

function boundedOpening(
  date: string,
  startTime: string,
  endTime: string,
) {
  const span = civilInterval(date, startTime, endTime);
  assert.ok(span);
  return {
    ...openingData(1, 0, LATER, startTime, endTime, date),
    startMin: span.start,
    endMin: span.end,
  };
}

function boundedClaim(
  employeeId: string,
  bookings: Array<{ shiftId: string; date: string; startTime: string; endTime: string }>,
) {
  return {
    employeeId,
    bookings: bookings.map((booking) => {
      const span = civilInterval(booking.date, booking.startTime, booking.endTime);
      assert.ok(span);
      return { ...booking, startMin: span.start, endMin: span.end };
    }),
  };
}

test("overnight bookings overlap across calendar dates when bounds are stored", async () => {
  const employee = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  const night = boundedOpening("2026-10-26", "22:00", "06:00");
  const early = boundedOpening("2026-10-27", "01:00", "03:00");
  const after = boundedOpening("2026-10-27", "06:00", "10:00");

  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "companies/co1/openings/night"), night);
    await setDoc(doc(db, "companies/co1/openings/early"), early);
    await setDoc(doc(db, "companies/co1/openings/after"), after);
  });

  const first = writeBatch(employee);
  first.update(doc(employee, "companies/co1/openings/night"), {
    taken: 1,
    heldSignupId: "co1_emp1~night",
  });
  first.set(doc(employee, "companies/co1/signups/co1_emp1~night"), selectedSignup("co1_emp1", "night"));
  first.set(
    doc(employee, "companies/co1/claims/co1_emp1"),
    boundedClaim("co1_emp1", [
      { shiftId: "night", date: "2026-10-26", startTime: "22:00", endTime: "06:00" },
    ]),
  );
  await assertSucceeds(first.commit());

  const overlap = writeBatch(employee);
  overlap.update(doc(employee, "companies/co1/openings/early"), {
    taken: 1,
    heldSignupId: "co1_emp1~early",
  });
  overlap.set(doc(employee, "companies/co1/signups/co1_emp1~early"), selectedSignup("co1_emp1", "early"));
  overlap.set(
    doc(employee, "companies/co1/claims/co1_emp1"),
    boundedClaim("co1_emp1", [
      { shiftId: "night", date: "2026-10-26", startTime: "22:00", endTime: "06:00" },
      { shiftId: "early", date: "2026-10-27", startTime: "01:00", endTime: "03:00" },
    ]),
  );
  await assertFails(overlap.commit());

  const adjacent = writeBatch(employee);
  adjacent.update(doc(employee, "companies/co1/openings/after"), {
    taken: 1,
    heldSignupId: "co1_emp1~after",
  });
  adjacent.set(
    doc(employee, "companies/co1/signups/co1_emp1~after"),
    selectedSignup("co1_emp1", "after"),
  );
  adjacent.set(
    doc(employee, "companies/co1/claims/co1_emp1"),
    boundedClaim("co1_emp1", [
      { shiftId: "night", date: "2026-10-26", startTime: "22:00", endTime: "06:00" },
      { shiftId: "after", date: "2026-10-27", startTime: "06:00", endTime: "10:00" },
    ]),
  );
  await assertSucceeds(adjacent.commit());
});

test("manager assignments share the claim ledger and cannot overlap", async () => {
  const owner = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  const employee = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  const otherOwner = testEnv.authenticatedContext("owner2", { email: "other@cafe.test" }).firestore();
  const signedOut = testEnv.unauthenticatedContext().firestore();
  const night = boundedOpening("2026-10-26", "22:00", "06:00");
  const early = boundedOpening("2026-10-27", "01:00", "03:00");
  const after = boundedOpening("2026-10-27", "06:00", "10:00");

  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "companies/co1/openings/assign-night"), night);
    await setDoc(doc(db, "companies/co1/openings/assign-early"), early);
    await setDoc(doc(db, "companies/co1/openings/assign-after"), after);
  });

  const assignment = (
    shiftId: string,
    date: string,
    startTime: string,
    endTime: string,
  ) => {
    const span = civilInterval(date, startTime, endTime);
    assert.ok(span);
    return {
      employeeId: "co1_emp1",
      shiftId,
      date,
      startTime,
      endTime,
      startMin: span.start,
      endMin: span.end,
    };
  };

  await assertFails(getDoc(doc(signedOut, "companies/co1/assignments/co1_emp1~assign-night")));
  await assertFails(
    setDoc(
      doc(employee, "companies/co1/assignments/co1_emp1~assign-night"),
      assignment("assign-night", "2026-10-26", "22:00", "06:00"),
    ),
  );
  await assertFails(
    setDoc(
      doc(otherOwner, "companies/co1/assignments/co1_emp1~assign-night"),
      assignment("assign-night", "2026-10-26", "22:00", "06:00"),
    ),
  );

  const first = writeBatch(owner);
  first.set(
    doc(owner, "companies/co1/claims/co1_emp1"),
    boundedClaim("co1_emp1", [
      { shiftId: "assign-night", date: "2026-10-26", startTime: "22:00", endTime: "06:00" },
    ]),
  );
  first.set(
    doc(owner, "companies/co1/assignments/co1_emp1~assign-night"),
    assignment("assign-night", "2026-10-26", "22:00", "06:00"),
  );
  await assertSucceeds(first.commit());

  const overlap = writeBatch(owner);
  overlap.set(
    doc(owner, "companies/co1/claims/co1_emp1"),
    boundedClaim("co1_emp1", [
      { shiftId: "assign-night", date: "2026-10-26", startTime: "22:00", endTime: "06:00" },
      { shiftId: "assign-early", date: "2026-10-27", startTime: "01:00", endTime: "03:00" },
    ]),
  );
  overlap.set(
    doc(owner, "companies/co1/assignments/co1_emp1~assign-early"),
    assignment("assign-early", "2026-10-27", "01:00", "03:00"),
  );
  await assertFails(overlap.commit());

  const adjacent = writeBatch(owner);
  adjacent.set(
    doc(owner, "companies/co1/claims/co1_emp1"),
    boundedClaim("co1_emp1", [
      { shiftId: "assign-night", date: "2026-10-26", startTime: "22:00", endTime: "06:00" },
      { shiftId: "assign-after", date: "2026-10-27", startTime: "06:00", endTime: "10:00" },
    ]),
  );
  adjacent.set(
    doc(owner, "companies/co1/assignments/co1_emp1~assign-after"),
    assignment("assign-after", "2026-10-27", "06:00", "10:00"),
  );
  await assertSucceeds(adjacent.commit());
});

test("only the owning manager can delete a company, and only after marking it closing", async () => {
  const owner = testEnv.authenticatedContext("owner1", { email: "ada@cafe.test" }).firestore();
  const employee = testEnv.authenticatedContext("emp1", { email: "sam@cafe.test" }).firestore();
  const otherOwner = testEnv.authenticatedContext("owner2", { email: "other@cafe.test" }).firestore();

  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "owners/owner1"), { companyId: "co1" });
    await setDoc(doc(db, "emails/ada@cafe.test"), { companyId: "co1" });
    await setDoc(doc(db, "joinReceipts/emp1"), {
      companyId: "co1",
      code: "ABCDE23456",
      createdAt: Date.now(),
    });
  });

  await assertFails(deleteDoc(doc(owner, "companies/co1")));
  await assertFails(deleteDoc(doc(owner, "companies/co1/hours/own")));
  await assertFails(deleteDoc(doc(owner, "companies/co1/roster/co1_emp1")));
  await assertFails(deleteDoc(doc(owner, "owners/owner1")));
  await assertFails(deleteDoc(doc(owner, "memberships/owner1")));
  await assertFails(deleteDoc(doc(employee, "memberships/emp1")));

  await assertFails(updateDoc(doc(otherOwner, "companies/co1"), { closingAt: Date.now() }));
  await assertFails(updateDoc(doc(employee, "companies/co1"), { closingAt: Date.now() }));
  await assertFails(updateDoc(doc(owner, "companies/co1"), { closingAt: "soon" }));
  await assertSucceeds(updateDoc(doc(owner, "companies/co1"), { closingAt: Date.now() }));

  await assertFails(deleteDoc(doc(employee, "companies/co1/hours/own")));
  await assertFails(deleteDoc(doc(employee, "companies/co1")));
  await assertFails(deleteDoc(doc(otherOwner, "companies/co1/hours/own")));
  await assertFails(deleteDoc(doc(otherOwner, "companies/co1")));
  await assertFails(deleteDoc(doc(owner, "companies/co2/published/schedule")));

  await assertSucceeds(deleteDoc(doc(owner, "companies/co1/hours/own")));
  await assertSucceeds(deleteDoc(doc(owner, "companies/co1/hours/other")));
  await assertSucceeds(deleteDoc(doc(owner, "companies/co1/openings/shift1")));
  await assertSucceeds(deleteDoc(doc(owner, "companies/co1/roster/co1_emp1")));
  await assertSucceeds(deleteDoc(doc(owner, "companies/co1/published/schedule")));
  await assertSucceeds(deleteDoc(doc(owner, "joinCodes/ABCDE23456")));
  await assertSucceeds(deleteDoc(doc(owner, "companies/co1")));

  await assertFails(deleteDoc(doc(owner, "memberships/owner2")));
  await assertFails(deleteDoc(doc(otherOwner, "memberships/owner2")));
  await assertSucceeds(deleteDoc(doc(owner, "owners/owner1")));
  await assertSucceeds(deleteDoc(doc(owner, "emails/ada@cafe.test")));
  await assertSucceeds(deleteDoc(doc(owner, "memberships/owner1")));

  await assertFails(deleteDoc(doc(owner, "memberships/emp1")));
  await assertSucceeds(deleteDoc(doc(employee, "joinReceipts/emp1")));
  await assertSucceeds(deleteDoc(doc(employee, "memberships/emp1")));

  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    assert.equal((await getDoc(doc(db, "companies/co1"))).exists(), false);
    assert.equal((await getDoc(doc(db, "companies/co2"))).exists(), true);
    assert.equal((await getDoc(doc(db, "memberships/owner2"))).exists(), true);
  });
});

test("a finished booking can leave the claim so a thirteenth shift is possible", async () => {
  const ids = Array.from({ length: 12 }, (_, index) => `past${index}`);
  const bookings = ids.map((shiftId, index) => {
    const date = `2026-10-${String(index + 1).padStart(2, "0")}`;
    const span = civilInterval(date, "09:00", "17:00");
    assert.ok(span);
    return { shiftId, date, startTime: "09:00", endTime: "17:00", startMin: span.start, endMin: span.end };
  });
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const [index, shiftId] of ids.entries()) {
      // The last shift has not finished yet.
      await setDoc(doc(db, `companies/co1/openings/${shiftId}`), openingData(1, 1, index === 11 ? LATER : EARLIER));
    }
    await setDoc(doc(db, "companies/co1/claims/co1_emp1"), { employeeId: "co1_emp1", bookings });
  });

  const employee = testEnv.authenticatedContext("emp1").firestore();
  const claim = doc(employee, "companies/co1/claims/co1_emp1");
  const without = (...gone: number[]) => ({
    employeeId: "co1_emp1",
    bookings: bookings.filter((_, index) => !gone.includes(index)),
  });

  await assertFails(setDoc(claim, without(11)));
  await assertFails(setDoc(claim, without(3, 4)));
  await assertFails(
    setDoc(claim, {
      employeeId: "co1_emp1",
      bookings: without(3).bookings.map((item, index) => (index === 0 ? { ...item, endMin: item.endMin + 1 } : item)),
    }),
  );
  await assertSucceeds(setDoc(claim, without(5)));

  const manager = testEnv.authenticatedContext("owner1").firestore();
  await assertSucceeds(setDoc(doc(manager, "companies/co1/claims/co1_emp1"), without(5, 0)));
  const stranger = testEnv.authenticatedContext("owner2").firestore();
  await assertFails(setDoc(doc(stranger, "companies/co1/claims/co1_emp1"), without(5, 0, 1)));
});

test("booking, cancelling and assigning still work for someone who already holds many shifts", async () => {
  const booking = (index: number) => {
    const date = `2026-10-${String(index + 1).padStart(2, "0")}`;
    const span = civilInterval(date, "09:00", "17:00");
    assert.ok(span);
    return {
      shiftId: `held${index}`,
      date,
      startTime: "09:00",
      endTime: "17:00",
      startMin: span.start,
      endMin: span.end,
    };
  };
  const opening = (index: number, taken: number) => {
    const { date, startTime, endTime, startMin, endMin } = booking(index);
    return { date, startTime, endTime, startMin, endMin, slots: 2, taken, endAt: LATER, heldSignupId: "", timeZone: "Europe/Dublin", area: "kitchen" };
  };
  const held = Array.from({ length: 10 }, (_, index) => booking(index));
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (let index = 0; index < 12; index += 1) {
      await setDoc(doc(db, `companies/co1/openings/held${index}`), opening(index, index < 10 ? 1 : 0));
    }
    for (const item of held) {
      await setDoc(
        doc(db, `companies/co1/signups/co1_emp1~${item.shiftId}`),
        selectedSignup("co1_emp1", item.shiftId),
      );
    }
    // The longest list of areas, with the matching one last, is the most work for the rules.
    await updateDoc(doc(db, "companies/co1/roster/co1_emp1"), {
      areas: [...Array.from({ length: 19 }, (_, index) => `area ${index}`), "kitchen"],
    });
    await setDoc(doc(db, "companies/co1/claims/co1_emp1"), { employeeId: "co1_emp1", bookings: held });
  });

  const employee = testEnv.authenticatedContext("emp1").firestore();
  const book = writeBatch(employee);
  book.update(doc(employee, "companies/co1/openings/held10"), { taken: 1, heldSignupId: "co1_emp1~held10" });
  book.set(doc(employee, "companies/co1/signups/co1_emp1~held10"), selectedSignup("co1_emp1", "held10"));
  book.set(doc(employee, "companies/co1/claims/co1_emp1"), { employeeId: "co1_emp1", bookings: [...held, booking(10)] });
  await assertSucceeds(book.commit());

  const manager = testEnv.authenticatedContext("owner1").firestore();
  const assign = writeBatch(manager);
  assign.set(doc(manager, "companies/co1/claims/co1_emp1"), {
    employeeId: "co1_emp1",
    bookings: [...held, booking(10), booking(11)],
  });
  assign.set(doc(manager, "companies/co1/assignments/co1_emp1~held11"), { employeeId: "co1_emp1", ...booking(11) });
  await assertSucceeds(assign.commit());

  const release = writeBatch(manager);
  release.set(doc(manager, "companies/co1/claims/co1_emp1"), { employeeId: "co1_emp1", bookings: [...held, booking(10)] });
  release.delete(doc(manager, "companies/co1/assignments/co1_emp1~held11"));
  await assertSucceeds(release.commit());

  const last = writeBatch(employee);
  last.update(doc(employee, "companies/co1/openings/held11"), { taken: 1, heldSignupId: "co1_emp1~held11" });
  last.set(doc(employee, "companies/co1/signups/co1_emp1~held11"), selectedSignup("co1_emp1", "held11"));
  last.set(doc(employee, "companies/co1/claims/co1_emp1"), {
    employeeId: "co1_emp1",
    bookings: [...held, booking(10), booking(11)],
  });
  await assertSucceeds(last.commit());

  const cancel = writeBatch(employee);
  cancel.update(doc(employee, "companies/co1/openings/held7"), { taken: 0, heldSignupId: "co1_emp1~held7" });
  cancel.delete(doc(employee, "companies/co1/signups/co1_emp1~held7"));
  cancel.set(doc(employee, "companies/co1/claims/co1_emp1"), {
    employeeId: "co1_emp1",
    bookings: [...held.filter((item) => item.shiftId !== "held7"), booking(10), booking(11)],
  });
  await assertSucceeds(cancel.commit());
});

test("a manager can take someone off a shift, and assigned people confirm for themselves", async () => {
  const booking = (index: number) => {
    const date = `2026-10-${String(index + 1).padStart(2, "0")}`;
    const span = civilInterval(date, "09:00", "17:00");
    assert.ok(span);
    return {
      shiftId: `busy${index}`,
      date,
      startTime: "09:00",
      endTime: "17:00",
      startMin: span.start,
      endMin: span.end,
    };
  };
  // The most a person can hold: eleven chosen and one assigned.
  const held = Array.from({ length: 12 }, (_, index) => booking(index));
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const { shiftId, ...clock } of held) {
      const chosen = shiftId !== "busy11";
      await setDoc(doc(db, `companies/co1/openings/${shiftId}`), {
        ...clock, slots: 2, taken: chosen ? 1 : 0, endAt: LATER, heldSignupId: "",
      });
      if (chosen) {
        await setDoc(doc(db, `companies/co1/signups/co1_emp1~${shiftId}`), selectedSignup("co1_emp1", shiftId));
      }
    }
    await setDoc(doc(db, "companies/co1/claims/co1_emp1"), { employeeId: "co1_emp1", bookings: held });
    await setDoc(doc(db, "companies/co1/assignments/co1_emp1~busy11"), { employeeId: "co1_emp1", ...held[11] });
  });

  const takeOff = (uid: string, parts: { claim?: boolean; seat?: boolean } = {}) => {
    const db = testEnv.authenticatedContext(uid).firestore();
    const batch = writeBatch(db);
    batch.delete(doc(db, "companies/co1/signups/co1_emp1~busy4"));
    if (parts.seat !== false) {
      batch.update(doc(db, "companies/co1/openings/busy4"), { taken: 0, heldSignupId: "co1_emp1~busy4" });
    }
    if (parts.claim !== false) {
      batch.set(doc(db, "companies/co1/claims/co1_emp1"), {
        employeeId: "co1_emp1",
        bookings: held.filter((item) => item.shiftId !== "busy4"),
      });
    }
    return batch.commit();
  };
  await assertFails(takeOff("owner2"));
  await assertFails(takeOff("emp2"));
  await assertFails(takeOff("owner1", { claim: false }));
  await assertFails(takeOff("owner1", { seat: false }));

  // The claim cannot drop a shift while the person is still on it.
  const manager = testEnv.authenticatedContext("owner1").firestore();
  await assertFails(
    setDoc(doc(manager, "companies/co1/claims/co1_emp1"), {
      employeeId: "co1_emp1",
      bookings: held.filter((item) => item.shiftId !== "busy4"),
    }),
  );
  await assertSucceeds(takeOff("owner1"));

  const path = "companies/co1/assignments/co1_emp1~busy11";
  const now = new Date().toISOString();
  const employee = testEnv.authenticatedContext("emp1").firestore();
  await assertFails(updateDoc(doc(manager, path), { confirmedAt: now }));
  await assertFails(updateDoc(doc(testEnv.authenticatedContext("emp2").firestore(), path), { confirmedAt: now }));
  await assertFails(updateDoc(doc(employee, path), { confirmedAt: now, startTime: "10:00" }));
  await assertSucceeds(updateDoc(doc(employee, path), { confirmedAt: now }));
  await assertFails(updateDoc(doc(employee, path), { confirmedAt: "" }));
});

/** emp1 as someone with twelve bookings, a long time-off record and sent hours. */
async function seedBusyEmployee() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const co = (path: string) => doc(db, `companies/co1/${path}`);
    await setDoc(doc(db, "joinReceipts/emp1"), { companyId: "co1", code: "ABCDE23456", createdAt: Date.now() });
    await setDoc(doc(db, "joinCodes/ABCDE23456"), { companyId: "co1", expiresAt: LATER });
    await setDoc(co("roster/co1_emp1"), {
      id: "co1_emp1", name: "Emp", role: "EMPLOYEE", companyId: "co1", createdAt: "2026-10-26T00:00:00.000Z",
    });
    await setDoc(co("directory/co1_emp1"), { email: "emp1@cafe.test" });
    await setDoc(co("claims/co1_emp1"), claimData("co1_emp1", [{ shiftId: "a0" }]));
    for (let index = 0; index < 12; index += 1) {
      await setDoc(co(`assignments/co1_emp1~a${index}`), {
        employeeId: "co1_emp1", shiftId: `a${index}`, date: "2026-10-27", startTime: "09:00", endTime: "17:00",
      });
    }
    for (let index = 0; index < 40; index += 1) {
      await setDoc(co(`timeOff/t${index}`), { employeeId: "co1_emp1", status: "approved" });
    }
    await setDoc(co("hours/h1"), { employeeId: "co1_emp1", shiftId: "a0" });
    await setDoc(co("availability/w1"), { employeeId: "co1_emp1" });
    await setDoc(co("signups/co1_emp1~old"), selectedSignup("co1_emp1", "old"));
  });
}

test("someone can leave in one write, but cannot erase records while staying or take hours along", async () => {
  await seedBusyEmployee();
  const db = testEnv.authenticatedContext("emp1").firestore();
  const co = (path: string) => doc(db, `companies/co1/${path}`);
  const leave = (end: boolean) => {
    const batch = writeBatch(db);
    for (let index = 0; index < 12; index += 1) batch.delete(co(`assignments/co1_emp1~a${index}`));
    for (let index = 0; index < 40; index += 1) batch.delete(co(`timeOff/t${index}`));
    batch.delete(co("claims/co1_emp1"));
    batch.delete(co("directory/co1_emp1"));
    batch.update(co("roster/co1_emp1"), { leftAt: new Date().toISOString() });
    if (end) {
      batch.delete(doc(db, "joinReceipts/emp1"));
      batch.delete(doc(db, "memberships/emp1"));
    }
    return batch.commit();
  };
  await assertFails(leave(false));
  await assertFails(deleteDoc(co("assignments/co1_emp1~a0")));
  await assertFails(deleteDoc(co("claims/co1_emp1")));
  await assertFails(deleteDoc(doc(db, "joinReceipts/emp1")));
  await assertFails(deleteDoc(doc(db, "memberships/emp1")));
  await assertFails(deleteDoc(doc(db, "memberships/owner1")));
  const withHours = writeBatch(db);
  withHours.delete(co("hours/h1"));
  withHours.update(co("roster/co1_emp1"), { leftAt: new Date().toISOString() });
  withHours.delete(doc(db, "memberships/emp1"));
  await assertFails(withHours.commit());

  await assertSucceeds(leave(true));
  await assertFails(getDoc(co("published/schedule")));

  // The same account can join again, and that clears the mark.
  const join = writeBatch(db);
  join.set(doc(db, "memberships/emp1"), {
    userId: "emp1", companyId: "co1", employeeId: "co1_emp1", role: "EMPLOYEE",
  });
  join.set(doc(db, "joinReceipts/emp1"), { companyId: "co1", code: "ABCDE23456", createdAt: Date.now() });
  join.set(co("roster/co1_emp1"), {
    id: "co1_emp1", name: "Emp", role: "EMPLOYEE", companyId: "co1", createdAt: new Date().toISOString(),
  });
  await assertSucceeds(join.commit());
});

test("a manager can end access and erase someone, only in their own company and only once marked", async () => {
  await seedBusyEmployee();
  const code = "NEWCD23456";
  const remove = (uid: string) => {
    const db = testEnv.authenticatedContext(uid).firestore();
    const batch = writeBatch(db);
    batch.delete(doc(db, "memberships/emp1"));
    batch.delete(doc(db, "joinReceipts/emp1"));
    batch.update(doc(db, "companies/co1/roster/co1_emp1"), { leftAt: new Date().toISOString() });
    batch.update(doc(db, "companies/co1"), { joinCode: code, joinCodeExpiresAt: LATER });
    batch.set(doc(db, "joinCodes", code), { companyId: "co1", expiresAt: LATER });
    batch.delete(doc(db, "joinCodes/ABCDE23456"));
    return batch.commit();
  };
  const records = [
    ...Array.from({ length: 12 }, (_, index) => `assignments/co1_emp1~a${index}`),
    "signups/co1_emp1~old", "hours/h1", "availability/w1", "timeOff/t0",
    "claims/co1_emp1", "directory/co1_emp1", "roster/co1_emp1",
  ];
  const manager = testEnv.authenticatedContext("owner1").firestore();
  const other = testEnv.authenticatedContext("owner2").firestore();
  const erase = (path: string) => deleteDoc(doc(manager, `companies/co1/${path}`));

  for (const path of ["hours/h1", "claims/co1_emp1", "roster/co1_emp1", "signups/co1_emp1~old"]) {
    await assertFails(erase(path));
  }
  await assertFails(remove("owner2"));
  await assertFails(remove("emp2"));
  await assertFails(deleteDoc(doc(other, "memberships/emp1")));
  await assertFails(deleteDoc(doc(manager, "memberships/owner1")));
  await assertSucceeds(remove("owner1"));

  // Access is over, and neither the old code nor the old receipt lets them back in.
  const removed = testEnv.authenticatedContext("emp1").firestore();
  await assertFails(getDoc(doc(removed, "companies/co1/published/schedule")));
  const join = writeBatch(removed);
  join.set(doc(removed, "memberships/emp1"), {
    userId: "emp1", companyId: "co1", employeeId: "co1_emp1", role: "EMPLOYEE",
  });
  join.set(doc(removed, "joinReceipts/emp1"), { companyId: "co1", code: "ABCDE23456", createdAt: Date.now() });
  await assertFails(join.commit());

  await assertFails(updateDoc(doc(manager, "companies/co1/roster/co1_emp1"), { leftAt: "" }));
  await assertFails(deleteDoc(doc(other, "companies/co1/hours/h1")));
  for (const path of records) await assertSucceeds(erase(path));
});

test("hours can be sent once per finished shift, and only by someone who was on it", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const co = (path: string) => doc(db, `companies/co1/${path}`);
    for (const id of ["done", "planned", "notmine"]) {
      await setDoc(co(`openings/${id}`), openingData(2, 1, EARLIER));
    }
    await setDoc(co("openings/later"), openingData(2, 1, LATER));
    await setDoc(co("signups/co1_emp1~done"), selectedSignup("co1_emp1", "done"));
    await setDoc(co("signups/co1_emp1~later"), selectedSignup("co1_emp1", "later"));
    await setDoc(co("assignments/co1_emp1~planned"), { employeeId: "co1_emp1", shiftId: "planned" });
  });
  const db = testEnv.authenticatedContext("emp1").firestore();
  const send = (shiftId: string, patch: Record<string, unknown> = {}, id = `co1_emp1~${shiftId}`) =>
    setDoc(doc(db, `companies/co1/hours/${id}`), {
      shiftId,
      employeeId: "co1_emp1",
      startTime: "09:00",
      endTime: "17:00",
      note: "",
      status: "SUBMITTED",
      submittedAt: "2026-10-27T18:00:00.000Z",
      ...patch,
    });

  await assertFails(send("later"));
  await assertFails(send("notmine"));
  await assertFails(send("done", {}, "second-copy"));
  await assertFails(send("done", { status: "APPROVED" }));
  await assertFails(send("done", { endTime: "99:00" }));
  await assertFails(send("done", { endTime: "09:00" }));
  await assertSucceeds(send("done"));
  await assertSucceeds(send("planned"));
});

test("employees fix hours until the manager approves, and corrections keep what was sent", async () => {
  const own = "companies/co1/hours/own";
  const employee = testEnv.authenticatedContext("emp1").firestore();
  const manager = testEnv.authenticatedContext("owner1").firestore();
  const otherManager = testEnv.authenticatedContext("owner2").firestore();
  const approval = {
    status: "APPROVED",
    startTime: "09:30",
    endTime: "17:00",
    sentStartTime: "09:00",
    sentEndTime: "18:00",
    reviewNote: "You arrived at 09:30",
    reviewedAt: "2026-10-28T08:00:00.000Z",
  };

  await assertSucceeds(updateDoc(doc(employee, own), { endTime: "18:00" }));
  await assertFails(updateDoc(doc(employee, own), { shiftId: "shift2" }));
  await assertFails(updateDoc(doc(employee, own), approval));
  await assertFails(updateDoc(doc(employee, "companies/co1/hours/other"), { endTime: "18:00" }));

  await assertFails(updateDoc(doc(otherManager, own), approval));
  await assertFails(updateDoc(doc(manager, own), { endTime: "16:00" }));
  await assertFails(updateDoc(doc(manager, own), { ...approval, sentEndTime: "17:00" }));
  await assertFails(updateDoc(doc(manager, own), { ...approval, employeeId: "co1_other" }));
  await assertSucceeds(updateDoc(doc(manager, own), approval));

  await assertFails(updateDoc(doc(employee, own), { endTime: "19:00" }));
  await assertFails(updateDoc(doc(manager, own), { ...approval, sentStartTime: "09:30" }));
  await assertSucceeds(updateDoc(doc(manager, own), { ...approval, endTime: "17:30" }));
});

test("people can only book shifts in the areas their manager set", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const [id, area] of [["cook", "kitchen"], ["serve", "floor"], ["any", ""]]) {
      await setDoc(doc(db, `companies/co1/openings/${id}`), { ...openingData(), area });
    }
  });
  const employee = testEnv.authenticatedContext("emp1").firestore();
  const manager = testEnv.authenticatedContext("owner1").firestore();
  const own = "companies/co1/roster/co1_emp1";
  const book = (shiftId: string) => {
    const batch = writeBatch(employee);
    const signupId = `co1_emp1~${shiftId}`;
    batch.update(doc(employee, `companies/co1/openings/${shiftId}`), { taken: 1, heldSignupId: signupId });
    batch.set(doc(employee, `companies/co1/signups/${signupId}`), selectedSignup("co1_emp1", shiftId));
    batch.set(doc(employee, "companies/co1/claims/co1_emp1"), claimData("co1_emp1", [{ shiftId }]));
    return batch.commit();
  };
  const cancelAll = () =>
    testEnv.withSecurityRulesDisabled(async (context) => {
      await deleteDoc(doc(context.firestore(), "companies/co1/claims/co1_emp1"));
    });

  await assertFails(updateDoc(doc(employee, own), { areas: ["floor"] }));
  await assertFails(updateDoc(doc(manager, own), { areas: "kitchen" }));
  await assertSucceeds(updateDoc(doc(manager, own), { areas: ["kitchen"] }));
  await assertFails(updateDoc(doc(employee, own), { areas: deleteField() }));
  await assertFails(updateDoc(doc(employee, "companies/co1/openings/serve"), { area: "kitchen" }));

  await assertFails(book("serve"));
  await assertSucceeds(book("cook"));
  await cancelAll();
  await assertSucceeds(book("any"));
  await cancelAll();
  await assertSucceeds(updateDoc(doc(manager, own), { areas: [] }));
  await assertSucceeds(book("serve"));
});

test("joining again keeps the areas the manager set", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await deleteDoc(doc(db, "memberships/emp1"));
    await updateDoc(doc(db, "companies/co1/roster/co1_emp1"), {
      areas: ["kitchen"],
      leftAt: "2026-10-28T00:00:00.000Z",
    });
  });
  const db = testEnv.authenticatedContext("emp1").firestore();
  const rejoin = (merge: boolean) => {
    const batch = writeBatch(db);
    batch.set(doc(db, "memberships/emp1"), {
      userId: "emp1", companyId: "co1", employeeId: "co1_emp1", role: "EMPLOYEE",
    });
    batch.set(doc(db, "joinReceipts/emp1"), { companyId: "co1", code: "ABCDE23456", createdAt: Date.now() });
    const person = {
      id: "co1_emp1", name: "Sam", role: "EMPLOYEE", companyId: "co1", createdAt: "2026-10-29T00:00:00.000Z",
    };
    const roster = doc(db, "companies/co1/roster/co1_emp1");
    if (merge) batch.set(roster, { ...person, leftAt: deleteField() }, { merge: true });
    else batch.set(roster, person);
    return batch.commit();
  };
  await assertFails(rejoin(false));
  await assertSucceeds(rejoin(true));
  const saved = (await getDoc(doc(db, "companies/co1/roster/co1_emp1"))).data();
  assert.deepEqual(saved?.areas, ["kitchen"]);
  assert.equal(saved?.leftAt, undefined);
});

test("the Advisor count goes up by one, stops at the limit and cannot be reset that day", async () => {
  const own = doc(testEnv.authenticatedContext("owner1").firestore(), "advisorUsage/owner1");
  const day = usageDay(Date.now());

  await assertFails(setDoc(own, { day, count: 0 }));
  await assertFails(setDoc(own, { day, count: 2 }));
  await assertFails(setDoc(own, { day: day + 1, count: 1 }));
  await assertFails(setDoc(own, { day: day - 1, count: 1 }));
  await assertFails(setDoc(own, { day, count: 1, note: "x" }));
  for (let count = 1; count <= ADVISOR_DAILY_LIMIT; count += 1) {
    await assertSucceeds(setDoc(own, { day, count }));
  }
  await assertFails(setDoc(own, { day, count: ADVISOR_DAILY_LIMIT + 1 }));
  await assertFails(setDoc(own, { day, count: 1 }));
  await assertFails(deleteDoc(own));

  for (const db of [
    testEnv.authenticatedContext("owner2").firestore(),
    testEnv.unauthenticatedContext().firestore(),
  ]) {
    await assertFails(getDoc(doc(db, "advisorUsage/owner1")));
    await assertFails(setDoc(doc(db, "advisorUsage/owner1"), { day, count: 1 }));
  }

  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "advisorUsage/owner1"), { day: day - 1, count: ADVISOR_DAILY_LIMIT });
  });
  await assertSucceeds(setDoc(own, { day, count: 1 }));
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "advisorUsage/owner1"), { day: day - 1, count: 3 });
  });
  await assertSucceeds(deleteDoc(own));
});
