import { useEffect, useState } from "react";
import { createProject } from "@/services/project.service";
import { generateProjectId } from "@/services/idGenerator.service";
import { getUsdToInrRate } from "@/services/currency.service";
import CustomerSelector from "@/components/admin/customer/CustomerSelector";
import type { Customer, PaymentPlan } from "@/types";

const PAYMENT_PLAN_PERCENTAGES: Record<
  Exclude<PaymentPlan, "custom">,
  number[]
> = {
  "100_advance": [100],
  "50_50": [50, 50],
  "30_40_30": [30, 40, 30],
};

type ProjectCurrency = "INR" | "USD";

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

export default function AddProjectModal({
  open,
  onClose,
  onCreated,
}: Props) {
  const [title, setTitle] = useState("");

  const [selectedCustomer, setSelectedCustomer] =
    useState<Customer | null>(null);

  const [budget, setBudget] = useState("");

  const [currency, setCurrency] =
    useState<ProjectCurrency>("INR");

  const [usdToInrRate, setUsdToInrRate] =
    useState<number | null>(null);

  const [loadingExchangeRate, setLoadingExchangeRate] =
    useState(false);

  const [exchangeRateError, setExchangeRateError] =
    useState(false);

  const [startDate, setStartDate] = useState("");
  const [deadline, setDeadline] = useState("");
  const [description, setDescription] = useState("");

  const [paymentPlan, setPaymentPlan] =
    useState<PaymentPlan>("30_40_30");

  const [customPercentages, setCustomPercentages] =
    useState<string[]>(["30", "40", "30"]);

  /*
   * Fetch the current USD → INR rate whenever
   * USD is selected and the modal is open.
   */
  useEffect(() => {
    if (!open || currency !== "USD") {
      return;
    }

    let cancelled = false;

    async function loadExchangeRate() {
      try {
        setLoadingExchangeRate(true);
        setExchangeRateError(false);

        const rate = await getUsdToInrRate();

        if (!cancelled) {
          setUsdToInrRate(rate);
        }
      } catch (error) {
        console.error(
          "Failed to load USD → INR exchange rate:",
          error
        );

        if (!cancelled) {
          setUsdToInrRate(null);
          setExchangeRateError(true);
        }
      } finally {
        if (!cancelled) {
          setLoadingExchangeRate(false);
        }
      }
    }

    loadExchangeRate();

    return () => {
      cancelled = true;
    };
  }, [open, currency]);

  const percentages =
    paymentPlan === "custom"
      ? customPercentages.map((value) => Number(value))
      : PAYMENT_PLAN_PERCENTAGES[paymentPlan];

  const percentageTotal = percentages.reduce(
    (total, value) => total + value,
    0
  );

  function updateCustomPercentage(
    index: number,
    value: string
  ) {
    setCustomPercentages((current) =>
      current.map((percentage, position) =>
        position === index ? value : percentage
      )
    );
  }

  function addCustomInstallment() {
    setCustomPercentages((current) => [
      ...current,
      "",
    ]);
  }

  function removeCustomInstallment(index: number) {
    setCustomPercentages((current) =>
      current.length > 1
        ? current.filter(
            (_, position) => position !== index
          )
        : current
    );
  }

  async function handleCreateProject() {
    if (
      !title ||
      !selectedCustomer ||
      !budget ||
      Number(budget) <= 0
    ) {
      alert("Please fill all required fields.");
      return;
    }

    if (
      !percentages.length ||
      percentages.some(
        (value) =>
          !Number.isFinite(value) || value <= 0
      ) ||
      percentageTotal !== 100
    ) {
      alert(
        "Installment percentages must be positive and total exactly 100%."
      );
      return;
    }

    try {
      const customerId =
        selectedCustomer.customerId;

      const projectId =
        await generateProjectId(customerId);

      console.log("Creating Project...");

      console.log({
        startDate,
        deadline,
        paymentPlan,
        percentages,
        currency,
      });

      await createProject({
        projectId,

        customerId,
        customerName: selectedCustomer.company,

        title,
        description,

        assignedStaffIds: [],

        status: "Planning",
        priority: "Medium",

        progress: 0,

        budget: Number(budget),

        totalCost: Number(budget),
        paidAmount: 0,

        currency,

        startDate,
        deadline,

        paymentPlan,
        milestonePercentages: percentages,
      });

      onCreated?.();
      onClose();

      setTitle("");
      setSelectedCustomer(null);
      setBudget("");
      setCurrency("INR");
      setUsdToInrRate(null);
      setExchangeRateError(false);
      setStartDate("");
      setDeadline("");
      setDescription("");
      setPaymentPlan("30_40_30");
      setCustomPercentages([
        "30",
        "40",
        "30",
      ]);
    } catch (error) {
      console.error(error);
      alert("Failed to create project.");
    }
  }

  if (!open) return null;

  const currencySymbol =
    currency === "USD" ? "$" : "₹";

  const budgetNumber = Number(budget);

  const inrReferenceValue =
    currency === "USD" &&
    usdToInrRate !== null &&
    Number.isFinite(budgetNumber) &&
    budgetNumber > 0
      ? budgetNumber * usdToInrRate
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-gray-700 bg-gray-900 p-8">

        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-2xl font-bold text-white">
            Create New Project
          </h2>

          <button
            onClick={onClose}
            className="text-2xl text-gray-400 hover:text-white"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {/* Main Fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

          {/* Project Title */}
          <input
            value={title}
            onChange={(e) =>
              setTitle(e.target.value)
            }
            placeholder="Project Title"
            className="rounded-xl border border-gray-700 bg-gray-800 p-3 text-white outline-none placeholder:text-gray-500 focus:border-blue-500"
          />

          {/* Customer */}
          <CustomerSelector
            value={selectedCustomer}
            onChange={setSelectedCustomer}
          />

          {/* Budget */}
          <div className="relative">
            <input
              type="number"
              min="0"
              step="0.01"
              value={budget}
              onChange={(e) =>
                setBudget(e.target.value)
              }
              placeholder="Project Amount"
              className="w-full rounded-xl border border-gray-700 bg-gray-800 p-3 pr-14 text-white outline-none placeholder:text-gray-500 focus:border-blue-500"
            />

            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 font-semibold">
              {currencySymbol}
            </span>
          </div>

          {/* Currency */}
          <select
            value={currency}
            onChange={(event) =>
              setCurrency(
                event.target.value as ProjectCurrency
              )
            }
            className="rounded-xl border border-gray-700 bg-gray-800 p-3 text-white outline-none focus:border-blue-500"
            aria-label="Project currency"
          >
            <option value="INR">
              🇮🇳 INR — Indian Rupee
            </option>

            <option value="USD">
              🇺🇸 USD — US Dollar
            </option>
          </select>

          {/* Payment Plan */}
          <select
            value={paymentPlan}
            onChange={(event) =>
              setPaymentPlan(
                event.target.value as PaymentPlan
              )
            }
            className="rounded-xl border border-gray-700 bg-gray-800 p-3 text-white outline-none focus:border-blue-500"
            aria-label="Payment plan"
          >
            <option value="100_advance">
              100% Advance
            </option>

            <option value="50_50">
              50 / 50
            </option>

            <option value="30_40_30">
              30 / 40 / 30
            </option>

            <option value="custom">
              Custom
            </option>
          </select>

          {/* Start Date */}
          <input
            type="date"
            value={startDate}
            onChange={(e) =>
              setStartDate(e.target.value)
            }
            className="rounded-xl border border-gray-700 bg-gray-800 p-3 text-white outline-none focus:border-blue-500"
          />

          {/* Deadline */}
          <input
            type="date"
            value={deadline}
            onChange={(e) =>
              setDeadline(e.target.value)
            }
            className="rounded-xl border border-gray-700 bg-gray-800 p-3 text-white outline-none focus:border-blue-500"
          />
        </div>

        {/* Currency Preview */}
        {budget && budgetNumber > 0 && (
          <div className="mt-5 rounded-xl border border-blue-500/20 bg-blue-500/5 p-4">

            <p className="text-sm text-gray-400">
              Project Value
            </p>

            <p className="mt-1 text-2xl font-bold text-white">
              {currency === "USD"
                ? `$${budgetNumber.toLocaleString(
                    "en-US"
                  )}`
                : `₹${budgetNumber.toLocaleString(
                    "en-IN"
                  )}`}
            </p>

            <p className="mt-1 text-xs text-gray-500">
              Currency: {currency}
            </p>

            {/* LIVE INR REFERENCE */}
            {currency === "USD" && (
              <div className="mt-4 border-t border-blue-500/10 pt-4">

                <p className="text-xs uppercase tracking-wider text-gray-500">
                  INR Reference Value
                </p>

                {loadingExchangeRate ? (
                  <p className="mt-1 text-sm text-gray-400">
                    Fetching current USD → INR rate...
                  </p>
                ) : exchangeRateError ? (
                  <p className="mt-1 text-sm text-red-400">
                    Unable to fetch the current exchange rate.
                  </p>
                ) : inrReferenceValue !== null &&
                  usdToInrRate !== null ? (
                  <>
                    <p className="mt-1 text-xl font-semibold text-blue-400">
                      ≈ ₹
                      {inrReferenceValue.toLocaleString(
                        "en-IN",
                        {
                          maximumFractionDigits: 2,
                        }
                      )}
                    </p>

                    <p className="mt-1 text-xs text-gray-500">
                      Live reference rate:
                      {" "}
                      1 USD ≈ ₹
                      {usdToInrRate.toLocaleString(
                        "en-IN",
                        {
                          maximumFractionDigits: 4,
                        }
                      )}
                    </p>
                  </>
                ) : null}

                <p className="mt-2 text-[11px] text-gray-600">
                  Reference only. This does not change
                  the project's USD amount.
                </p>

              </div>
            )}
          </div>
        )}

        {/* Custom Installments */}
        {paymentPlan === "custom" && (
          <div className="mt-5 rounded-xl border border-gray-700 bg-gray-800/50 p-4">

            <div className="mb-3 flex items-center justify-between">
              <p className="font-medium text-white">
                Custom installment percentages
              </p>

              <span
                className={
                  percentageTotal === 100
                    ? "text-emerald-400"
                    : "text-red-400"
                }
              >
                Total: {percentageTotal}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">

              {customPercentages.map(
                (percentage, index) => (
                  <div
                    key={index}
                    className="flex gap-2"
                  >
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={percentage}
                      onChange={(event) =>
                        updateCustomPercentage(
                          index,
                          event.target.value
                        )
                      }
                      placeholder={`Installment ${
                        index + 1
                      } %`}
                      className="min-w-0 flex-1 rounded-xl border border-gray-700 bg-gray-900 p-3 text-white outline-none"
                    />

                    {customPercentages.length >
                      1 && (
                      <button
                        type="button"
                        onClick={() =>
                          removeCustomInstallment(
                            index
                          )
                        }
                        className="rounded-xl border border-gray-700 px-3 text-gray-400 hover:text-white"
                        aria-label={`Remove installment ${
                          index + 1
                        }`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                )
              )}
            </div>

            <button
              type="button"
              onClick={addCustomInstallment}
              className="mt-3 text-sm text-blue-400 hover:text-blue-300"
            >
              + Add installment
            </button>
          </div>
        )}

        {/* Description */}
        <textarea
          value={description}
          onChange={(e) =>
            setDescription(e.target.value)
          }
          placeholder="Project Description"
          className="mt-5 h-32 w-full rounded-xl border border-gray-700 bg-gray-800 p-3 text-white outline-none placeholder:text-gray-500 focus:border-blue-500"
        />

        {/* Actions */}
        <div className="mt-6 flex justify-end gap-3">

          <button
            onClick={onClose}
            className="rounded-xl border border-gray-700 px-6 py-3 text-gray-300 hover:bg-white/5"
          >
            Cancel
          </button>

          <button
            onClick={handleCreateProject}
            className="rounded-xl bg-blue-600 px-6 py-3 font-semibold text-white hover:bg-blue-700"
          >
            Create Project
          </button>

        </div>
      </div>
    </div>
  );
}