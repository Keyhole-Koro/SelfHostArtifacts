import { Hono } from "hono";
import type { Child } from "hono/jsx";
import type { AppEnv } from "../../core/app.ts";
import { formFields } from "../../core/request.ts";
import { CsrfField, formatTime, Page } from "../../ui/layout.tsx";
import { approve, deny, isWaiting, pairingNamed } from "../pairing.ts";
import { fromForm, onlyOwner } from "../session.ts";
import type { PairingRow } from "../store.ts";

/** Where the owner lets a computer in. The address comes from `artifact login`, with the code that it shows. */
export const pairingScreen = new Hono<AppEnv>();

pairingScreen.get("/pair/:code", onlyOwner, async (c) => {
  const { viewer } = c.var;
  const pairing = await pairingNamed(c.var.work, c.req.param("code"));
  if (!isWaiting(pairing)) {
    const { title, body } = closed(pairing);
    return c.html(
      <Page title="Login request" viewer={viewer} narrow>
        <h1>{title}</h1>
        <p class="muted">{body}</p>
      </Page>,
      pairing ? 200 : 404,
    );
  }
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

/** What the page says when there is nothing to decide any more, as after a reload. */
function closed(pairing: PairingRow | undefined): { title: string; body: Child } {
  if (pairing?.status === "approved")
    return { title: `${pairing.name} can publish`, body: <>This request was approved. You can close this tab.</> };
  if (pairing?.status === "denied")
    return {
      title: "This request was denied",
      body: (
        <>
          {pairing.name} cannot publish. Run <code>artifact login</code> again if that was a mistake.
        </>
      ),
    };
  return {
    title: "This login request has expired",
    body: (
      <>
        Requests last 10 minutes. Run <code>artifact login</code> again.
      </>
    ),
  };
}

pairingScreen.post("/pair/:code", onlyOwner, fromForm, async (c) => {
  const { work, viewer } = c.var;
  const code = c.req.param("code");
  const howItStands = () => c.redirect(`/pair/${code}`, 303);
  const pairing = await pairingNamed(work, code);
  if (!isWaiting(pairing)) return howItStands();
  const approved = (await formFields(c)).one("decision") === "approve";
  const decided = approved ? await approve(work, pairing, viewer.userId) : await deny(work, pairing);
  if (!decided) return howItStands();
  return c.html(
    <Page title="Device" viewer={viewer} narrow>
      <h1>{approved ? `${pairing.name} can now publish` : "Denied"}</h1>
      <p class="muted">You can close this tab and go back to the terminal.</p>
    </Page>,
  );
});
