import { useContext, useEffect, useState } from "react";
import PropTypes from "prop-types";
import axios from "axios";
import { toast } from "react-toastify";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";

// Phase 7B. Online payment for a visit, lab booking or medicine order.
// The server sets the amount and the provider. With the test provider the
// patient chooses the result on a screen that says no money moves; a real
// gateway would send the patient to its own page instead.
const OnlinePaymentDialog = ({ purpose, targetId, title, onClose, onPaid }) => {
  const { t, tm } = useLanguage();
  const { backendUrl, token } = useContext(AppContext);
  const [session, setSession] = useState(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let active = true;
    axios
      .post(backendUrl + "/api/payments/checkout", { purpose, targetId }, { headers: { token } })
      .then(({ data }) => {
        if (!active) return;
        if (!data.success) {
          toast.error(tm(data));
          onClose();
          return;
        }
        if (data.checkout?.kind === "redirect" && data.checkout.url) {
          window.location.assign(data.checkout.url);
          return;
        }
        setSession(data);
        setBusy(false);
      })
      .catch((error) => {
        if (!active) return;
        toast.error(tm(error.response?.data || error));
        onClose();
      });
    return () => {
      active = false;
    };
    // Starts one checkout per opened dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finishTest = async (outcome) => {
    if (!session || busy) return;
    setBusy(true);
    try {
      const { data } = await axios.post(
        backendUrl + "/api/payments/demo/complete",
        { paymentId: session.payment._id, outcome },
        { headers: { token } }
      );
      if (data.result === "paid") {
        toast.success(tm(data));
        onPaid();
      } else {
        toast.info(tm(data));
        onClose();
      }
    } catch (error) {
      toast.error(tm(error.response?.data || error));
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const payment = session?.payment;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        aria-labelledby="online-payment-title"
        aria-modal="true"
        className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"
        role="dialog"
      >
        {payment?.isTest && (
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-amber-700">
            {t("Test payment · no money moves")}
          </p>
        )}
        <h2 className="mb-3 text-xl font-semibold text-gray-900" id="online-payment-title">
          {t(title)}
        </h2>
        {!payment ? (
          <p className="text-sm text-slate-500">{t("Preparing payment...")}</p>
        ) : (
          <>
            <p className="mb-1 text-sm text-gray-600">
              {t("Amount due:")} <strong>Rs {Number(payment.amountRs).toLocaleString("en-PK")}</strong>
            </p>
            {payment.payeeName && (
              <p className="mb-4 text-sm text-gray-600">
                {t("To:")} {payment.payeeName}
              </p>
            )}
            {payment.isTest && (
              <p className="mb-5 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                {t("This server has no payment gateway connected. This test screen does not contact any bank or wallet and no money is charged. Never enter a PIN, OTP or card number here.")}
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                className="hms-button-secondary disabled:opacity-50"
                disabled={busy}
                onClick={onClose}
                type="button"
              >
                {t("Cancel")}
              </button>
              {payment.isTest && (
                <>
                  <button
                    className="hms-button-secondary disabled:opacity-50"
                    disabled={busy}
                    onClick={() => finishTest("failed")}
                    type="button"
                  >
                    {t("Simulate failed payment")}
                  </button>
                  <button
                    className="hms-button-primary disabled:opacity-50"
                    disabled={busy}
                    onClick={() => finishTest("paid")}
                    type="button"
                  >
                    {busy ? t("Processing...") : t("Simulate successful payment")}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

OnlinePaymentDialog.propTypes = {
  purpose: PropTypes.oneOf(["appointment", "lab-order", "pharmacy-order"]).isRequired,
  targetId: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
  onPaid: PropTypes.func.isRequired,
};

export default OnlinePaymentDialog;
