import { useState, useEffect, useCallback } from "react";
import { api } from "./model";

export function useLive(refresh: () => void) {
  useEffect(() => {
    let disposed = false,
      socket: WebSocket,
      timer: number,
      debounce: number;
    function connect() {
      socket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/live",
      );
      socket.onmessage = () => {
        clearTimeout(debounce);
        debounce = window.setTimeout(() => {
          refresh();
          window.dispatchEvent(new Event("activity"));
        }, 150);
      };
      socket.onclose = () => {
        if (!disposed) timer = window.setTimeout(connect, 3000);
      };
    }
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(debounce);
      socket.close();
    };
  }, [refresh]);
}

export function useFeed<T>(path: string) {
  const [data, set] = useState<T>();
  const [error, setError] = useState("");
  const [version, bump] = useState(0);
  const reload = useCallback(() => bump((n) => n + 1), []);
  useEffect(() => {
    set(undefined);
    setError("");
  }, [path]);
  useEffect(() => {
    if (!path) return;
    let active = true;
    api<T>(path)
      .then((d) => {
        if (active) {
          set(d);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, version]);
  useEffect(() => {
    if (!path) return;
    window.addEventListener("activity", reload);
    const timer = setInterval(reload, 15000);
    return () => {
      window.removeEventListener("activity", reload);
      clearInterval(timer);
    };
  }, [reload, path]);
  return { data, error, reload };
}
export function useAction(onSuccess: () => void) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  async function run(
    route: string,
    body: unknown,
    notice: string,
    method = "POST",
  ) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(route, body, method);
      setMessage(notice);
      onSuccess();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, error, message };
}
export function useClock() {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
export function left(until: string, now: number) {
  const n = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
