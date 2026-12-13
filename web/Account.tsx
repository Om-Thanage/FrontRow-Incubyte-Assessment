import { useState } from "react";
import {
  Mail,
  KeyRound,
  ShieldCheck,
  Monitor,
  Smartphone,
  ChevronRight,
  Copy,
  Check,
  LogOut,
} from "lucide-react";
import { api } from "./model";
import { useFeed } from "./live";
import { CodeInput, Modal, NewPassword, formValues } from "./controls";
import "./account.css";

type Device = {
  id: string;
  current: boolean;
  started: string;
  expires: string;
  device: string;
};
type Profile = {
  email: string;
  role: string;
  enabled: boolean;
  remaining: number;
  sessions: Device[];
};
const actions = {
  email: ["Change email", "Send verification code"],
  verify: ["Check your inbox", "Verify email"],
  password: ["Change password", "Save new password"],
  start: ["Set up two-factor", "Get setup key"],
  enable: ["Connect authenticator", "Enable two-factor"],
  disable: ["Turn off two-factor", "Turn off two-factor"],
  codes: ["Save your recovery codes", "I’ve saved my codes"],
};
type Action = keyof typeof actions;

function Edit({
  action,
  enabled,
  close,
  finish,
}: {
  action: Action;
  enabled: boolean;
  close: () => void;
  finish: (notice: string, email?: string) => void;
}) {
  const [step, setStep] = useState(action);
  const [recipient, setRecipient] = useState("");
  const [setup, setSetup] = useState<{ qr: string; secret: string }>();
  const [codes, setCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reauth = ["email", "password", "start", "disable"].includes(step);
  async function submit(form: HTMLFormElement) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const input = formValues(form);
      switch (step) {
        case "email":
          await api("/account/email", input);
          setRecipient(input.email);
          setStep("verify");
          break;
        case "verify": {
          const { email } = await api<{ email: string }>(
            "/account/email/confirm",
            input,
          );
          finish(
            "Email verified. Use the new address next time you sign in.",
            email,
          );
          break;
        }
        case "password":
          await api("/account/password", input);
          finish("Password updated. Other sessions have been signed out.");
          break;
        case "start":
          setSetup(
            await api<{ qr: string; secret: string }>(
              "/account/totp/start",
              input,
            ),
          );
          setStep("enable");
          break;
        case "enable": {
          const result = await api<{ codes: string[] }>(
            "/account/totp/enable",
            input,
          );
          setCodes(result.codes);
          setSetup(undefined);
          setStep("codes");
          break;
        }
        case "codes":
          finish("Two-factor authentication is on.");
          break;
        case "disable":
          await api("/account/totp/disable", input);
          finish(
            "Two-factor authentication is off. Your recovery codes have expired.",
          );
          break;
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function dismiss() {
    if (busy) return;
    if (step === "codes") {
      if (
        window.confirm("These codes can’t be shown again. Have you saved them?")
      )
        finish("Two-factor authentication is on.");
    } else close();
  }
  return (
    <Modal title={actions[step][0]} close={dismiss}>
      <form
        className="accountForm"
        key={step}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
      >
        {step === "email" && (
          <>
            <p>
              We’ll send a code to your new address. Your sign-in email stays
              the same until you verify it.
            </p>
            <label>
              New email
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                maxLength={254}
              />
            </label>
          </>
        )}
        {step === "start" && (
          <p>
            You’ll need an authenticator app on your phone. First, confirm your
            password.
          </p>
        )}
        {step === "disable" && (
          <p>
            Anyone with your password will be able to sign in. This also removes
            your recovery codes.
          </p>
        )}
        {reauth && (
          <label>
            Current password
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              maxLength={128}
            />
          </label>
        )}
        {step === "password" && <NewPassword />}
        {reauth && enabled && <CodeInput kind="factor" />}
        {reauth && (
          <p>After this change, you’ll be signed out everywhere else.</p>
        )}
        {step === "verify" && (
          <>
            <p>
              Enter the code sent to <strong>{recipient}</strong> within 10
              minutes. Keep this window open.
            </p>
            <CodeInput kind="email" />
            <button
              className="link"
              disabled={busy}
              type="button"
              onClick={() => {
                setStep("email");
                setError("");
              }}
            >
              Change address or request a new code
            </button>
          </>
        )}
        {step === "enable" && setup && (
          <>
            <p>
              Scan with your authenticator app or enter the key manually. Finish
              setup within 10 minutes.
            </p>
            <img
              alt="Authenticator setup QR code"
              className="setupQr"
              src={setup.qr}
            />
            <code className="setupKey">{setup.secret}</code>
            <CodeInput kind="setup" />
          </>
        )}
        {step === "codes" && (
          <>
            <p>
              Keep these eight single-use codes in your password manager. They
              let you sign in if you lose your phone. You won’t see this list
              again.
            </p>
            <div className="backupCodes">
              {codes.map((code) => (
                <code key={code}>{code}</code>
              ))}
            </div>
            <button
              type="button"
              className="link"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(codes.join("\n"));
                  setCopied(true);
                } catch {
                  setError("Select the codes and copy them manually.");
                }
              }}
            >
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy codes"}
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="primary">
          {busy ? "Please wait…" : actions[step][1]}
        </button>
      </form>
    </Modal>
  );
}
const stamp = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
export default function Account({
  updateEmail,
}: {
  updateEmail: (email: string) => void;
}) {
  const { data, error, reload } = useFeed<Profile>("/account");
  const [edit, setEdit] = useState<Action>();
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  async function revoke(id: string) {
    setFailure("");
    setBusy(true);
    try {
      await api("/account/sessions/" + id, undefined, "DELETE");
      setMessage(
        id === "others" ? "Other sessions signed out." : "Session signed out.",
      );
      reload();
    } catch (err) {
      setFailure((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <div className="empty">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="link" onClick={reload}>
              Retry
            </button>
          </>
        ) : (
          <p>Loading account…</p>
        )}
      </div>
    );
  const rows = [
    {
      icon: Mail,
      title: "Email address",
      info: data.email,
      action: "email",
      label: "Change email",
    },
    {
      icon: KeyRound,
      title: "Password",
      info: "Update the password you use to sign in.",
      action: "password",
      label: "Change password",
    },
    {
      icon: ShieldCheck,
      title: "Two-factor authentication",
      info: data.enabled
        ? "On · " + data.remaining + " recovery codes left"
        : "Use an authenticator app for an extra sign-in step.",
      action: data.enabled ? "disable" : "start",
      label: data.enabled ? "Turn off" : "Set up",
    },
  ] as const;
  return (
    <section className="accountPage">
      <div>
        <div className="kicker">
          {data.role === "admin" ? "Organizer" : "Fan"} account
        </div>
        <h2>Account settings</h2>
      </div>
      {message && (
        <p role="status">
          <Check size={17} />
          {message}
        </p>
      )}
      {(failure || error) && <p role="alert">{failure || error}</p>}
      <div className="accountBox">
        {rows.map(({ icon: Icon, title, info, action, label }) => (
          <button
            key={title}
            className="accountLine"
            onClick={() => {
              setEdit(action);
              setMessage("");
              setFailure("");
            }}
          >
            <span className="accountIcon">
              <Icon />
            </span>
            <span className="accountInfo">
              <strong>{title}</strong>
              <span>{info}</span>
            </span>
            <span className="accountAction">
              {label}
              <ChevronRight />
            </span>
          </button>
        ))}
      </div>
      <div className="devicesTitle">
        <h3>Active sessions</h3>
        {data.sessions.length > 1 && (
          <button
            className="link"
            disabled={busy}
            onClick={() => revoke("others")}
          >
            Sign out all others
          </button>
        )}
      </div>
      <div className="accountBox">
        {data.sessions.map((d) => (
          <div className="accountLine" key={d.id}>
            <span className="accountIcon">
              {/Android|iOS/.test(d.device) ? <Smartphone /> : <Monitor />}
            </span>
            <span className="accountInfo">
              <strong>{d.device}</strong>
              <span>
                Signed in {stamp(d.started)} · Expires {stamp(d.expires)}
              </span>
            </span>
            {d.current ? (
              <span className="thisSession">This session</span>
            ) : (
              <button
                disabled={busy}
                className="accountAction"
                onClick={() => revoke(d.id)}
              >
                <LogOut />
                Sign out session
              </button>
            )}
          </div>
        ))}
      </div>
      {edit && (
        <Edit
          action={edit}
          enabled={data.enabled}
          close={() => setEdit(undefined)}
          finish={(text, email) => {
            if (email) updateEmail(email);
            setMessage(text);
            setEdit(undefined);
            reload();
          }}
        />
      )}
    </section>
  );
}
