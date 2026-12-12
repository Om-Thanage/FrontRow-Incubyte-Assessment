import type { TestContext } from "node:test";
import { fixture, credentials, admin } from "./fixture.ts";
export const show = {
  code: "LIVE",
  name: "Blue Hour",
  venue: "NCPA, Mumbai",
  category: "Music",
  date: "2030-02-01T19:00:00+05:30",
  price: 500.55,
  seats: 4,
};
export async function catalog(t: TestContext) {
  const env = await fixture(t);
  const { request } = env;
  const staff = (await request("/auth/login", admin)).data.token;
  const fan = (await request("/auth/register", credentials)).data.token;
  const add = (
    data: Partial<typeof show> & {
      zones?: { name: string; capacity: number; price: number }[];
    } = {},
  ) => request("/events", { ...show, ...data }, staff);
  const list = async (query = "") =>
    (await request("/events" + query, undefined, fan)).data;
  const event = (await add()).data;
  return { ...env, staff, fan, add, event, list, path: "/events/" + event.id };
}
