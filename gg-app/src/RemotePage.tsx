import { useEffect, useState } from "react";
import {
  waitForReady,
  getTelegramStatus,
  saveTelegramConfig,
  getServeStatus,
  startServe,
  stopServe,
  setRemoteActive,
  hasModelSource,
} from "./agent";
import { useSettingsPageReady } from "./settings-ready";
import { Field, Pill, SetActions, SetLink, SetNote, SetRow, SetSection, Val } from "./settings-ui";
import { toast } from "./toast";

/**
 * Settings → Remote: talk to your sessions from Telegram. The bot's setup
 * mirrors `ggcoder telegram`: a BotFather token and your numeric user ID,
 * verified sidecar-side (getMe) and saved to ~/.gg/telegram.json. A saved
 * token is never shown again, only a masked preview. Under it, serving this
 * machine to the bot, on and off.
 */
export function RemotePage(): React.ReactElement {
  const [botToken, setBotToken] = useState("");
  const [userId, setUserId] = useState("");
  const [tokenPreview, setTokenPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serving, setServing] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [botRead, setBotRead] = useState(false);
  const [serveRead, setServeRead] = useState(false);
  // Off would flip to Live, and the fields fill in, once these land.
  useSettingsPageReady(botRead && serveRead);

  async function refreshServe(): Promise<void> {
    await waitForReady();
    const serve = await getServeStatus();
    setServing(serve.running);
    setConfigured(serve.configured);
  }

  useEffect(() => {
    void waitForReady()
      .then(() => getTelegramStatus())
      .then((s) => {
        if (s.configured) {
          if (s.userId) setUserId(String(s.userId));
          if (s.tokenPreview) setTokenPreview(s.tokenPreview);
        }
      })
      .catch(() => {})
      .finally(() => setBotRead(true));
    void refreshServe()
      .catch(() => {})
      .finally(() => setServeRead(true));
  }, []);

  const canSave = (botToken.trim().length > 0 || tokenPreview !== null) && userId.trim().length > 0;

  async function save(): Promise<void> {
    if (!canSave || saving) return;
    setSaving(true);
    setError(null);
    try {
      await saveTelegramConfig(botToken.trim(), userId.trim());
      toast("Telegram connected.", "success");
      void refreshServe().catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggleServe(): Promise<void> {
    if (switching) return;
    setSwitching(true);
    try {
      if (serving) {
        await stopServe();
        setServing(false);
        // Keep the macOS tray's Remote label in step.
        void setRemoteActive(false);
        toast("Stopped serving.", "success");
      } else {
        // The bot hands messages to an agent, so serving needs a provider.
        if (!(await hasModelSource())) {
          toast("Connect an AI provider first.", "warning");
          return;
        }
        await startServe();
        setServing(true);
        void setRemoteActive(true);
        toast("Serving on Telegram. Message your bot.", "success");
      }
    } catch (e) {
      toast(`Serve failed: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setSwitching(false);
    }
  }

  return (
    <>
      <SetSection title="Bot">
        <SetRow
          name="Bot token"
          desc={
            tokenPreview ? (
              <>{`Saved (${tokenPreview}). Paste a new one to replace it`}</>
            ) : (
              <>
                Create a bot with <SetLink href="https://t.me/BotFather">@BotFather</SetLink>{" "}
                (/newbot), then paste its token
              </>
            )
          }
        >
          <Field
            aria-label="Bot token"
            value={botToken}
            placeholder={tokenPreview ? "Leave blank to keep" : "123456789:ABCdef…"}
            onChange={(e) => setBotToken(e.target.value)}
          />
        </SetRow>
        <SetRow
          name="Your Telegram user ID"
          desc={
            <>
              Message <SetLink href="https://t.me/userinfobot">@userinfobot</SetLink> for your ID
            </>
          }
        >
          <Field
            aria-label="Your Telegram user ID"
            value={userId}
            placeholder="123456789"
            inputMode="numeric"
            onChange={(e) => setUserId(e.target.value.replace(/[^0-9]/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
            }}
          />
        </SetRow>
        {error && <SetNote tone="bad">{error}</SetNote>}
        <SetActions>
          <Pill primary disabled={!canSave || saving} onClick={() => void save()}>
            {saving ? "Verifying…" : "Save bot"}
          </Pill>
        </SetActions>
      </SetSection>
      <SetSection title="Serving">
        <SetRow
          name="Status"
          desc={
            serving
              ? "Message your bot to talk to your agent"
              : configured
                ? "Start serving to reach your agent from your phone"
                : "Save your bot first, then start serving"
          }
          on={serving}
        >
          {serving ? (
            <Val glyph={"✓"} tone="ok">
              Live
            </Val>
          ) : (
            <Val>Off</Val>
          )}
          <Pill
            disabled={switching || (!serving && !configured)}
            title={!serving && !configured ? "Save your bot first" : undefined}
            onClick={() => void toggleServe()}
          >
            {switching ? "Working…" : serving ? "Stop serving" : "Start serving"}
          </Pill>
        </SetRow>
      </SetSection>
    </>
  );
}
