import {
  DB,
  Input,
  add,
  check,
  data,
  get,
  notify,
  num,
  revise,
  str,
} from "./core";
const visible = ["confirmed", "started"];
const select = {
  id: true,
  scheduledFor: true,
  numberOfPlayers: true,
  status: true,
  device: { select: { label: true } },
};

// A team invitation never reserves another slot or grants permission to spend.
export async function groupAction(
  db: DB,
  owner: string,
  action: string,
  p: Input,
) {
  const reservation = str(p.reservation);
  const row = await db.reservation.findUnique({
    where: { id: reservation },
    select: { ...select, customerId: true },
  });
  check(
    row && visible.includes(row.status) && row.numberOfPlayers >= 2,
    "رزرو چندنفره فعال لازم است",
    409,
  );
  const id = "roster:" + reservation;
  if (action === "shareBooking") {
    const team = await get(db, str(p.team));
    check(
      row.customerId === owner &&
        team?.kind === "team" &&
        team.owner === owner &&
        team.state === "active",
      "فقط کاپیتان و صاحب رزرو می‌تواند دعوت کند",
      403,
    );
    const invited: string[] = data(team).members;
    check(invited.length >= 2, "ابتدا هم‌تیمی‌ها را دعوت کنید");
    await add(
      db,
      "roster",
      owner,
      { reservation, team: team.id, invited, accepted: [] },
      id,
    );
    for (const member of invited)
      await notify(
        db,
        id + ":" + member,
        member,
        "دعوت به بازی گروهی " + data(team).title + " در بخش دوستان",
      );
    return { id };
  }
  const roster = await get(db, id),
    d = data(roster);
  check(
    roster?.kind === "roster" &&
      roster.state === "active" &&
      d.invited.includes(owner),
    "دعوت معتبر نیست",
    403,
  );
  const team = await get(db, d.team);
  check(
    team?.state === "active" && data(team).members.includes(owner),
    "عضو این تیم نیستید",
    403,
  );
  const accepted: string[] = d.accepted.filter((m: string) => m !== owner);
  if (p.accept === true) {
    check(accepted.length < row.numberOfPlayers, "ظرفیت تکمیل است", 409);
    accepted.push(owner);
  }
  await revise(db, roster, p.version, "active", { ...d, accepted });
  return { accepted: p.accept === true, count: accepted.length };
}
export async function groupView(db: DB, id: string, teams: string[]) {
  const bookings = await db.reservation.findMany({
    where: {
      customerId: id,
      status: { in: visible },
      numberOfPlayers: { gte: 2 },
    },
    select,
    orderBy: { scheduledFor: "asc" },
  });
  const groups = [];
  const shared = new Set<string>();
  if (teams.length)
    for (const r of await db.document.findMany({
      where: { kind: "roster", state: "active" },
    })) {
      const d = data(r);
      if (!teams.includes(d.team) || !d.invited.includes(id)) continue;
      const b = await db.reservation.findUnique({
        where: { id: d.reservation },
        select,
      });
      if (!b || !visible.includes(b.status)) continue;
      shared.add(b.id);
      groups.push({
        ...b,
        version: r.version,
        team: d.team,
        accepted: d.accepted.includes(id),
        count: d.accepted.length,
      });
    }
  return { bookings: bookings.filter((b) => !shared.has(b.id)), groups };
}
export async function rosterForPayment(
  db: DB,
  reservation: string | null,
  payer: string,
  capacity: number,
) {
  if (!reservation) return null;
  const r = await get(db, "roster:" + reservation),
    d = data(r);
  if (
    !r ||
    r.state !== "active" ||
    !d.accepted.includes(payer) ||
    d.accepted.length < 2
  )
    return null;
  const booking = await db.reservation.findUniqueOrThrow({
    where: { id: reservation },
    select: { ...select, customerId: true },
  });
  const team = await get(db, d.team);
  if (
    !team ||
    team.state !== "active" ||
    booking.customerId !== r.owner ||
    !["started", "completed"].includes(booking.status)
  )
    return null;
  const members: string[] = d.accepted;
  if (
    members.length > Math.min(booking.numberOfPlayers, capacity) ||
    members.some((x) => !data(team).members.includes(x))
  )
    return null;
  return {
    row: r,
    members,
    title: str(data(team).title),
    count: num(members.length, 2),
  };
}
