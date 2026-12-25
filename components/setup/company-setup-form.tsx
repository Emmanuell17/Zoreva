"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { templateDefaults } from "@/lib/company/defaults";
import { ownerIdFromAuth, persistNewCompanyWorkspace } from "@/lib/company/store";
import {
  hasFieldErrors,
  validateCount,
  validateEmail,
  validateRequired,
  validateTimeRange,
  type FieldErrors,
} from "@/lib/validation";

type ShiftDraft = {
  name: string;
  startTime: string;
  endTime: string;
  slots: string;
};

type FormState = {
  companyName: string;
  managerName: string;
  email: string;
  shifts: ShiftDraft[];
};

const steps = [
  { title: "Your company", hint: "Who is using Zoreva." },
  { title: "Your usual shifts", hint: "Used as shortcuts when you plan a week." },
] as const;

function draftFromIndex(index: number): ShiftDraft {
  const preset = templateDefaults(index);
  return {
    name: preset.name,
    startTime: preset.startTime,
    endTime: preset.endTime,
    slots: String(preset.slots),
  };
}

function resizeShifts(current: ShiftDraft[], count: number): ShiftDraft[] {
  const next = current.slice(0, count);
  while (next.length < count) {
    next.push(draftFromIndex(next.length));
  }
  return next;
}

export function CompanySetupForm() {
  const router = useRouter();
  const { user, configured, signOut, setRole } = useAuth();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState<FormState>(() => ({
    companyName: "",
    managerName: user?.displayName ?? "",
    email: user?.email ?? "",
    shifts: [draftFromIndex(0), draftFromIndex(1)],
  }));
  const [errors, setErrors] = useState<FieldErrors>({} as FieldErrors);
  const [formError, setFormError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const submitLock = useRef(false);
  const managerName = form.managerName || user?.displayName || "";
  const email = form.email || user?.email || "";

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateShift(index: number, patch: Partial<ShiftDraft>) {
    setForm((current) => ({
      ...current,
      shifts: current.shifts.map((shift, shiftIndex) =>
        shiftIndex === index ? { ...shift, ...patch } : shift,
      ),
    }));
  }

  function validateStep(index: number): FieldErrors {
    if (index === 0) {
      return {
        companyName: validateRequired(form.companyName, "Company name"),
        managerName: validateRequired(managerName, "Manager name"),
        email: validateEmail(email),
      };
    }

    const next: FieldErrors = {};
    form.shifts.forEach((shift, shiftIndex) => {
      const times = validateTimeRange(shift.startTime, shift.endTime);
      next[`shift-${shiftIndex}-name`] = validateRequired(shift.name, "Shift name");
      next[`shift-${shiftIndex}-startTime`] = times.startTime;
      next[`shift-${shiftIndex}-endTime`] = times.endTime;
      next[`shift-${shiftIndex}-slots`] = validateCount(
        shift.slots,
        "People needed",
        1,
        50,
      );
    });
    return next;
  }

  function goNext() {
    const nextErrors = validateStep(step);
    setErrors(nextErrors);
    setTouched((current) => ({
      ...current,
      ...Object.fromEntries(Object.keys(nextErrors).map((key) => [key, true])),
    }));
    if (hasFieldErrors(nextErrors)) return;

    setStep((current) => Math.min(current + 1, steps.length - 1));
  }

  async function handleSubmit() {
    if (submitLock.current) return;
    const nextErrors = validateStep(1);
    setErrors(nextErrors);
    setFormError(null);
    if (hasFieldErrors(nextErrors)) return;

    const ownerId = ownerIdFromAuth({ uid: user?.uid, configured });
    if (!ownerId) return;

    submitLock.current = true;
    setSubmitting(true);
    try {
      await persistNewCompanyWorkspace(
        ownerId,
        {
          companyName: form.companyName,
          managerName,
          email: user?.email || email,
          employeeCount: 1,
          shiftTemplates: form.shifts.map((shift) => ({
            name: shift.name,
            startTime: shift.startTime,
            endTime: shift.endTime,
            slots: Number(shift.slots),
            positions: [],
          })),
        },
        user?.email,
      );
      setRole("ADMIN");
      router.replace("/admin");
    } catch {
      setFormError("Could not save the company. Check your connection and try again.");
      setSubmitting(false);
      submitLock.current = false;
    }
  }

  return (
    <div>
      <p className="text-sm font-medium text-muted">
        Step {step + 1} of {steps.length}
      </p>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight">{steps[step].title}</h1>
      <p className="mt-1 text-muted">{steps[step].hint}</p>

      <div className="mt-8 flex flex-col gap-4">
        {step === 0 ? (
          <>
            <Input
              label="Company name"
              name="companyName"
              value={form.companyName}
              placeholder="e.g. Oak Street Bakery"
              error={touched.companyName ? errors.companyName : undefined}
              onChange={(event) => setField("companyName", event.target.value)}
            />
            <Input
              label="Manager name"
              name="managerName"
              value={managerName}
              placeholder="Your name"
              error={touched.managerName ? errors.managerName : undefined}
              onChange={(event) => setField("managerName", event.target.value)}
            />
            <Input
              label="Email address"
              name="email"
              type="email"
              value={email}
              placeholder="you@company.com"
              error={touched.email ? errors.email : undefined}
              onChange={(event) => setField("email", event.target.value)}
            />
          </>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-5">
            {form.shifts.map((shift, index) => (
              <fieldset
                key={`shift-${index}`}
                className="rounded-lg border border-border bg-surface p-4"
              >
                <legend className="px-1 text-sm font-medium text-muted">
                  Shift {index + 1}
                </legend>
                <div className="flex flex-col gap-3">
                  <Input
                    label="Shift name"
                    name={`shift-${index}-name`}
                    value={shift.name}
                    placeholder="e.g. Morning"
                    error={
                      touched[`shift-${index}-name`]
                        ? errors[`shift-${index}-name`]
                        : undefined
                    }
                    onChange={(event) => updateShift(index, { name: event.target.value })}
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label="Start"
                      name={`shift-${index}-startTime`}
                      type="time"
                      value={shift.startTime}
                      error={
                        touched[`shift-${index}-startTime`]
                          ? errors[`shift-${index}-startTime`]
                          : undefined
                      }
                      onChange={(event) =>
                        updateShift(index, { startTime: event.target.value })
                      }
                    />
                    <Input
                      label="End"
                      name={`shift-${index}-endTime`}
                      type="time"
                      value={shift.endTime}
                      error={
                        touched[`shift-${index}-endTime`]
                          ? errors[`shift-${index}-endTime`]
                          : undefined
                      }
                      onChange={(event) =>
                        updateShift(index, { endTime: event.target.value })
                      }
                    />
                  </div>
                  <Input
                    label="People needed"
                    name={`shift-${index}-slots`}
                    type="number"
                    min={1}
                    max={50}
                    value={shift.slots}
                    error={
                      touched[`shift-${index}-slots`]
                        ? errors[`shift-${index}-slots`]
                        : undefined
                    }
                    onChange={(event) => updateShift(index, { slots: event.target.value })}
                  />
                </div>
                {form.shifts.length > 1 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="mt-3"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        shifts: current.shifts.filter((_, position) => position !== index),
                      }))
                    }
                  >
                    Remove
                  </Button>
                ) : null}
              </fieldset>
            ))}
            {form.shifts.length < 6 ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    shifts: resizeShifts(current.shifts, current.shifts.length + 1),
                  }))
                }
              >
                Add another shift
              </Button>
            ) : null}
          </div>
        ) : null}

        {formError ? (
          <p role="alert" className="text-sm text-danger">
            {formError}
          </p>
        ) : null}

        <div className="flex gap-2 pt-2">
          {step > 0 ? (
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => setStep((current) => current - 1)}
            >
              Back
            </Button>
          ) : null}
          {step < steps.length - 1 ? (
            <Button type="button" className="flex-1" onClick={goNext}>
              Continue
            </Button>
          ) : (
            <Button
              type="button"
              className="flex-1"
              loading={submitting}
              onClick={() => void handleSubmit()}
            >
              Create company
            </Button>
          )}
        </div>
      </div>

      {configured ? (
        <p className="mt-6 text-center text-xs text-muted">
          <button
            type="button"
            className="underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => void signOut().then(() => router.replace("/login"))}
          >
            Sign out
          </button>
        </p>
      ) : null}
    </div>
  );
}
