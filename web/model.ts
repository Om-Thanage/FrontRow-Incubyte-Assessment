export type Show = {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: string;
  price: number;
  date: string;
  art: number;
  seats: number;
  taken: number[];
  held: number[];
  performers: string;
  description: string;
  available: number;
};
export type Booking = Pick<
  Show,
  "name" | "venue" | "date" | "art" | "category" | "id"
> & {
  tickets: number;
  total: number;
  seats: number[];
  status: "confirmed" | "cancelled";
  bookedAt: string;
  payment: string | null;
  refundFrom: string | null;
  refundBy: string | null;
};
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export type Session = { user: { email: string; role: string }; token: string };
export const money = (value: number) =>
  "₹" + value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const day = (date: string) =>
  new Date(date).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    weekday: "short",
  });
export const time = (date: string) =>
  new Date(date)
    .toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .toUpperCase();
export const localDate = (date: string) =>
  new Date(Date.parse(date) + 19800000).toISOString().slice(0, 16);
export const closed = (show: Show) =>
  show.available === 0 || Date.parse(show.date) <= Date.now();

export async function api<T>(
  route: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
  key?: string,
): Promise<T> {
  const session: Session | null = JSON.parse(
    sessionStorage.getItem("session") ?? "null",
  );
  const response = await fetch("/api" + route, {
    method,
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Authorization: "Bearer " + session.token } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
  }).catch(() => {
    throw new ApiError(
      0,
      "Connection lost. Check My bookings before trying again.",
    );
  });
  const result = await response.json().catch(() => {
    throw new ApiError(
      response.status,
      "Service unavailable. Please try again shortly.",
    );
  });
  if (!response.ok) {
    if (response.status === 401 && session)
      window.dispatchEvent(new Event("expired"));
    throw new ApiError(
      response.status,
      result.error || "Could not complete this request",
    );
  }
  return result;
}

export const columns = 12;
export function rowName(row: number): string {
  return (
    (row >= 26 ? rowName(Math.floor(row / 26) - 1) : "") +
    String.fromCharCode(65 + (row % 26))
  );
}
export const seatLabel = (n: number) =>
  rowName(Math.floor((n - 1) / columns)) + (((n - 1) % columns) + 1);
export function artwork(art: number) {
  return art === -1
    ? {
        backgroundImage: "url(/spotlight.webp)",
        backgroundSize: "cover",
        backgroundPosition: "center",
      }
    : {
        backgroundImage: "url(/events.webp)",
        backgroundSize: "202% 306%",
        backgroundPosition:
          (art % 2 ? 100 : 0) + "% " + Math.floor(art / 2) * 50 + "%",
      };
}
