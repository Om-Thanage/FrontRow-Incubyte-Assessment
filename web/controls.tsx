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

export function Auth({
  done,
  close,
}: {
  done: (session: Session) => void;
  close: () => void;
}) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={register ? "Join Frontrow" : "Welcome back"} close={close}>
      <form
        className="grid gap-5 mt-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            done(
              await api<Session>(
                "/auth/" + (register ? "register" : "login"),
                Object.fromEntries(new FormData(e.currentTarget)),
              ),
            );
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Email
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={128}
            placeholder="At least 8 characters"
            autoComplete={register ? "new-password" : "current-password"}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="primary">
          {register ? "Create account" : "Sign in"}
          <ArrowRight />
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setRegister(!register);
            setError("");
          }}
        >
          {register ? "Back to sign in" : "Create account"}
        </button>
      </form>
    </Modal>
  );
}
