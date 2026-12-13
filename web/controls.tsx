import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, ArrowRight } from "lucide-react";
import { api, type Session } from "./model";

export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="modalBody">
        <button aria-label="Close" className="round close" onClick={close}>
          <X />
        </button>
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function NewPassword() {
  return (
    <>
      <label>
        New password
        <input
          name="newPassword"
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
          placeholder="At least 8 characters"
        />
      </label>
      <label>
        Confirm new password
        <input
          name="confirm"
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
        />
      </label>
    </>
  );
}
export function formValues(form: HTMLFormElement) {
  const { confirm, ...data } = Object.fromEntries(new FormData(form)) as Record<
    string,
    string
  >;
  if (confirm !== undefined && confirm !== data.newPassword)
    throw Error("The passwords don’t match.");
  return data;
}
export function CodeInput({ kind }: { kind: "email" | "factor" | "setup" }) {
  const factor = kind === "factor",
    digits = kind === "email" ? 8 : 6;
  return (
    <label>
      {factor
        ? "Authenticator or recovery code"
        : kind === "setup"
          ? "Authenticator code"
          : "Email verification code"}
      <input
        required
        name={factor ? "factor" : "code"}
        autoComplete="one-time-code"
        inputMode={factor ? "text" : "numeric"}
        pattern={factor ? undefined : "[0-9]{" + digits + "}"}
        maxLength={factor ? 32 : digits}
        placeholder={
          factor ? "6 digits or a recovery code" : digits + " digits"
        }
      />
    </label>
  );
}
const actions = {
  login: ["Welcome back", "Sign in"],
  register: ["Join Frontrow", "Create account"],
  forgot: ["Forgot password?", "Send reset code"],
  reset: ["Reset password", "Reset password"],
  factor: ["Two-factor sign-in", "Verify and sign in"],
};
type Step = keyof typeof actions;
export function Auth({
  done,
  close,
}: {
  done: (session: Session) => void;
  close: () => void;
}) {
  const [step, setStep] = useState<Step>("login");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<Record<string, string>>({});
  function go(next: Step) {
    setStep(next);
    setError("");
    setNotice("");
    if (next !== "factor") pending.current = {};
  }
  const password = step === "login" || step === "register";
  return (
    <Modal title={actions[step][0]} close={close}>
      <form
        key={step}
        className="grid gap-4 mt-6"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const data = formValues(e.currentTarget);
            if (step === "forgot") {
              await api("/auth/forgot", { email });
              go("reset");
            } else if (step === "reset") {
              await api("/auth/reset", { ...data, email });
              go("login");
              setNotice("Password reset. Sign in with your new password.");
            } else {
              const values = { ...pending.current, ...data, email };
              const result = await api<Session | { requiresFactor: true }>(
                step === "register" ? "/auth/register" : "/auth/login",
                values,
              );
              if ("requiresFactor" in result) {
                pending.current = values;
                go("factor");
              } else done(result);
            }
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {notice && <p role="status">{notice}</p>}
        {step === "forgot" && (
          <p>Enter your account email to request a one-time reset code.</p>
        )}
        {(password || step === "forgot") && (
          <label>
            Email
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}
        {password && (
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete={
                step === "register" ? "new-password" : "current-password"
              }
              placeholder="At least 8 characters"
            />
          </label>
        )}
        {step === "login" && (
          <button
            type="button"
            className="link justify-self-end text-sm"
            disabled={busy}
            onClick={() => go("forgot")}
          >
            Forgot password?
          </button>
        )}
        {step === "factor" && (
          <>
            <p>
              Enter a fresh code from your authenticator app or use one of your
              saved recovery codes.
            </p>
            <CodeInput kind="factor" />
          </>
        )}
        {step === "reset" && (
          <>
            <p className="break-words">
              If {email} is registered, a code will arrive shortly. It expires
              in 10 minutes.
            </p>
            <CodeInput kind="email" />
            <NewPassword />
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="primary">
          {busy ? "Please wait…" : actions[step][1]}
          <ArrowRight />
        </button>
        {step === "reset" && (
          <button
            type="button"
            disabled={busy}
            className="link"
            onClick={() => go("forgot")}
          >
            Request another code
          </button>
        )}
        <button
          type="button"
          className="link"
          disabled={busy}
          onClick={() => go(step === "login" ? "register" : "login")}
        >
          {step === "login" ? "Create account" : "Back to sign in"}
        </button>
      </form>
    </Modal>
  );
}
