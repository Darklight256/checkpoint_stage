import { day, local, check, period, Input } from "./core";
export function range(p: Input) {
  const start = p.from ? day(p.from) : local().startOf("day"),
    m = period(start.toJSDate());
  let from = start,
    to = start.plus({ days: 1 });
  if (p.period === "week") {
    from = start.minus({ days: (start.weekday + 1) % 7 });
    to = from.plus({ weeks: 1 });
  } else if (p.period === "year") {
    const y = Number(m.key.slice(0, 4));
    from = day(y + "-01-01");
    to = day(y + 1 + "-01-01");
  } else if (p.period === "custom") to = day(p.to).plus({ days: 1 });
  else if (p.period !== "day") {
    from = local(m.start);
    to = local(m.end);
  }
  check(to > from && to.diff(from, "days").days <= 3660, "بازه نامعتبر است");
  return { gte: from.toJSDate(), lt: to.toJSDate() };
}
