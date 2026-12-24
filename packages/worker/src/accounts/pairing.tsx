import { type Context, Hono } from "hono";
import type { Child } from "hono/jsx";
import type { AppEnv } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { randomId } from "../core/encoding.ts";
import { formFields } from "../core/request.ts";
import { CsrfField, formatTime, Page } from "../ui/layout.tsx";
import { fromForm, onlyOwner } from "./session.ts";

export const pairingScreen = new Hono<AppEnv>();

interface PairingRow {
  code: string;
  name: string;
  requested_ip: string | null;
  status: string;
  public_key: string;
  expires_at: string;
}

function findPairing(c: Context<AppEnv>, code: string): Promise<PairingRow | null> {
  return c.env.DB.prepare("select * from pairings where code = ?").bind(code.toUpperCase()).first<PairingRow>();
}

function isPending(row: PairingRow | null): row is PairingRow {
  return row?.status === "pending" && Date.parse(row.expires_at) > Date.now();
}

async function pendingPairing(c: Context<AppEnv>, code: string): Promise<PairingRow | undefined> {
  const row = await findPairing(c, code);
  return isPending(row) ? row : undefined;
}

/** What the approval page says once a request can no longer be approved (e.g. on reload). */
function closedPairing(row: PairingRow | null): { title: string; body: Child } {
  if (row?.status === "approved") {
    return { title: `${row.name} can publish`, body: <>This request was approved. You can close this tab.</> };
  }
  if (row?.status === "denied") {
    return {
      title: "This request was denied",
      body: (
        <>
          {row.name} cannot publish. Run <code>artifact login</code> again if that was a mistake.
        </>
      ),
    };
  }
  return {
    title: "This login request has expired",
    body: (
      <>
        Requests last 10 minutes. Run <code>artifact login</code> again.
      </>
    ),
  };
}

pairingScreen.get("/pair/:code", onlyOwner, async (c) => {
  const viewer = c.get("viewer");
  const row = await findPairing(c, c.req.param("code"));
  if (!isPending(row)) {
    const closed = closedPairing(row);
    return c.html(
      <Page title="Login request" viewer={viewer} narrow>
        <h1>{closed.title}</h1>
        <p class="muted">{closed.body}</p>
      </Page>,
      row ? 200 : 404,
    );
  }
  const pairing = row;
  return c.html(
    <Page title="Approve device" viewer={viewer} narrow>
      <h1>Let this device publish?</h1>
      <div class="card">
        <p>Check that the terminal shows the same code:</p>
        <p class="code">{pairing.code}</p>
        <p>
          Device name: <strong>{pairing.name}</strong>
          <br />
          <span class="muted">
            Requested from {pairing.requested_ip ?? "an unknown address"} · expires {formatTime(pairing.expires_at)}
          </span>
        </p>
        <div class="row">
          <form class="inline" method="post" action={`/pair/${pairing.code}`}>
            <CsrfField token={viewer.csrf} />
            <input type="hidden" name="decision" value="approve" />
            <button class="primary" type="submit">
              Approve
            </button>
          </form>
          <form class="inline" method="post" action={`/pair/${pairing.code}`}>
            <CsrfField token={viewer.csrf} />
            <input type="hidden" name="decision" value="deny" />
            <button class="danger" type="submit">
              Deny
            </button>
          </form>
        </div>
      </div>
      <p class="muted">
        If you did not run <code>artifact login</code> just now, deny it.
      </p>
    </Page>,
  );
});

pairingScreen.post("/pair/:code", onlyOwner, fromForm, async (c) => {
  const viewer = c.get("viewer");
  const pairing = await pendingPairing(c, c.req.param("code"));
  if (!pairing) return c.redirect(`/pair/${c.req.param("code")}`, 303);
  const decision = (await formFields(c)).one("decision");
  if (decision === "approve") {
    const deviceId = randomId();
    const now = new Date().toISOString();
    const [inserted, claimed] = await c.env.DB.batch([
      // The INSERT itself checks that the pairing is still claimable. D1 executes a batch as one
      // transaction, so two approval requests cannot both create a device.
      c.env.DB.prepare(
        `insert into devices (id, name, public_key, created_at, user_id)
         select ?, name, public_key, ?, ? from pairings
         where code = ? and status = 'pending' and expires_at > ?`,
      ).bind(deviceId, now, viewer.userId, pairing.code, now),
      c.env.DB.prepare(
        `update pairings set status = 'approved', device_id = ?
         where code = ? and status = 'pending' and expires_at > ?
           and exists (select 1 from devices where id = ?)`,
      ).bind(deviceId, pairing.code, now, deviceId),
    ]);
    if (inserted?.meta.changes !== 1 || claimed?.meta.changes !== 1) {
      return c.redirect(`/pair/${c.req.param("code")}`, 303);
    }
    await audit(c.var.work, "device.approve", { type: "device", id: deviceId }, { metadata: { name: pairing.name } });
  } else {
    await c.env.DB.prepare(
      "update pairings set status = 'denied' where code = ? and status = 'pending' and expires_at > ?",
    )
      .bind(pairing.code, new Date().toISOString())
      .run();
    await audit(c.var.work, "device.deny", { type: "pairing", id: null }, { metadata: { name: pairing.name } });
  }
  return c.html(
    <Page title="Device" viewer={viewer} narrow>
      <h1>{decision === "approve" ? `${pairing.name} can now publish` : "Denied"}</h1>
      <p class="muted">You can close this tab and go back to the terminal.</p>
    </Page>,
  );
});
