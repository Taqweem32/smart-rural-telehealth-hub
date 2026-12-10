import { useState } from "react";
import axios from "axios";

// Phase 8A. "Change my password" for every role. The server checks the
// current password, applies the role's rules (8+ characters, 12+ for
// administrators, at most 72 bytes) and signs out the account's other
// devices. `forced` shows the first-sign-in explanation.
const maxBytes = 72;
const byteLength = (value) => new TextEncoder().encode(value).length;

const ChangePasswordForm = ({ backendUrl, path, headers, t, tm, minLength = 8, forced = false, onChanged }) => {
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [status, setStatus] = useState({ kind: "", text: "" });
  const [busy, setBusy] = useState(false);

  const localProblem = () => {
    if (form.newPassword.length < minLength) {
      return minLength > 8
        ? "Administrator passwords must be at least 12 characters long"
        : "Password should be at least 8 characters long";
    }
    if (byteLength(form.newPassword) > maxBytes) return "Password is too long";
    if (form.newPassword !== form.confirm) return "The new passwords do not match";
    return "";
  };

  const submit = async (event) => {
    event.preventDefault();
    const problem = localProblem();
    if (problem) {
      setStatus({ kind: "error", text: t(problem) });
      return;
    }
    setBusy(true);
    setStatus({ kind: "", text: "" });
    try {
      const { data } = await axios.post(
        backendUrl + path,
        { currentPassword: form.currentPassword, newPassword: form.newPassword },
        { headers }
      );
      if (data.success) {
        setForm({ currentPassword: "", newPassword: "", confirm: "" });
        setStatus({ kind: "success", text: tm(data) });
        if (onChanged) onChanged(data);
      } else {
        setStatus({ kind: "error", text: tm(data) });
      }
    } catch (error) {
      setStatus({ kind: "error", text: tm(error.response?.data || error) });
    } finally {
      setBusy(false);
    }
  };

  const field = (name, label, autoComplete) => (
    <label className="block text-sm text-slate-600">
      {t(label)}
      <input
        autoComplete={autoComplete}
        className="hms-control mt-1 w-full"
        maxLength={200}
        name={name}
        onChange={(event) => setForm((current) => ({ ...current, [name]: event.target.value }))}
        required
        type="password"
        value={form[name]}
      />
    </label>
  );

  return (
    <form className="space-y-3" onSubmit={submit}>
      {forced && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {t("Your password was set by an administrator. Choose your own password to continue.")}
        </p>
      )}
      {field("currentPassword", forced ? "Password you were given" : "Current password", "current-password")}
      {field("newPassword", "New password", "new-password")}
      {field("confirm", "Repeat the new password", "new-password")}
      <p className="text-xs text-slate-500">
        {t(minLength > 8 ? "At least 12 characters." : "At least 8 characters.")}{" "}
        {t("Other devices signed in to this account will be signed out.")}
      </p>
      {status.text && (
        <p
          className={`text-sm ${status.kind === "success" ? "text-emerald-700" : "text-red-700"}`}
          role={status.kind === "error" ? "alert" : "status"}
        >
          {status.text}
        </p>
      )}
      <button className="hms-button-primary disabled:opacity-50" disabled={busy} type="submit">
        {busy ? t("Saving...") : t("Change password")}
      </button>
    </form>
  );
};

export default ChangePasswordForm;
