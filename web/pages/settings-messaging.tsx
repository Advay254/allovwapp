import type { Settings, SettingsView } from '@allov/shared';
import { Toggle } from '../components/toggle';
import { KeepDeletedToggle } from './settings-keep-deleted';
import { Num, SectionCard } from './settings-section';

export function MessagingCard({ view }: { view: SettingsView }) {
  return (
    <SectionCard
      title="Sending rules"
      description="Messages are queued and leave one at a time. These values decide the pace and the protection against copy and paste floods."
      view={view}
      build={(d) => ({ messaging: d.messaging })}
    >
      {(d, set, off) => {
        const m = d.messaging;
        const put = (patch: Partial<Settings['messaging']>) =>
          set({ ...d, messaging: { ...m, ...patch } });
        const human = (patch: Partial<Settings['messaging']['humanLike']>) =>
          put({ humanLike: { ...m.humanLike, ...patch } });
        return (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Num
                label="Shortest wait between sends (ms)"
                value={m.paceMinMs}
                min={0}
                max={600000}
                onChange={(v) => put({ paceMinMs: v })}
                disabled={off}
              />
              <Num
                label="Longest wait between sends (ms)"
                value={m.paceMaxMs}
                min={0}
                max={600000}
                onChange={(v) => put({ paceMaxMs: v })}
                disabled={off}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Num
                label="Daily cap per session"
                helper="Messages beyond a cap wait for the next window. They are not dropped."
                value={m.perDayCap}
                min={50}
                max={100000}
                onChange={(v) => put({ perDayCap: v })}
                disabled={off}
              />
              <Num
                label="Hourly cap per session"
                value={m.perHourCap}
                min={10}
                max={10000}
                onChange={(v) => put({ perHourCap: v })}
                disabled={off}
              />
              <Num
                label="Per minute cap per session"
                value={m.perMinuteCap}
                min={1}
                max={600}
                onChange={(v) => put({ perMinuteCap: v })}
                disabled={off}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Num
                label="Warm-up first day cap"
                helper="Used by sessions that have warm-up on."
                value={m.warmupStartCap}
                min={10}
                max={10000}
                onChange={(v) => put({ warmupStartCap: v })}
                disabled={off}
              />
              <Num
                label="Warm-up length (days)"
                value={m.warmupDays}
                min={1}
                max={90}
                onChange={(v) => put({ warmupDays: v })}
                disabled={off}
              />
            </div>
            <KeepDeletedToggle
              checked={m.keepDeleted}
              disabled={off}
              onChange={(v) => put({ keepDeleted: v })}
            />
            <Toggle
              label="Start warm-up for newly linked numbers"
              info="When a number is linked for the first time, its daily cap starts low and rises over the warm-up days. You can switch it off per session."
              checked={m.warmupNewSessions}
              disabled={off}
              onChange={(v) => put({ warmupNewSessions: v })}
            />
            <Toggle
              label="Pause a session when most sends fail"
              info="Sending from that session waits, and a session.paused webhook event is sent, until the failures leave the look-back window."
              checked={m.autoPauseEnabled}
              disabled={off}
              onChange={(v) => put({ autoPauseEnabled: v })}
            />
            <Num
              label="Failed share that pauses it (%)"
              value={m.autoPausePercent}
              min={10}
              max={100}
              onChange={(v) => put({ autoPausePercent: v })}
              disabled={off || !m.autoPauseEnabled}
            />
            <Toggle
              label="Slow down when sends fail"
              info="On, a session whose recent sends fail too often waits twice as long between messages and uses half the caps."
              help="These rules lower the risk. WhatsApp can still restrict a number, and sending to people who did not agree to hear from you is a common cause."
              checked={m.slowdownEnabled}
              disabled={off}
              onChange={(v) => put({ slowdownEnabled: v })}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <Num
                label="Failed share that triggers it (%)"
                value={m.slowdownFailurePercent}
                min={5}
                max={100}
                onChange={(v) => put({ slowdownFailurePercent: v })}
                disabled={off || !m.slowdownEnabled}
              />
              <Num
                label="Sends needed first"
                value={m.slowdownMinSample}
                min={5}
                max={1000}
                onChange={(v) => put({ slowdownMinSample: v })}
                disabled={off || !m.slowdownEnabled}
              />
              <Num
                label="Look back (minutes)"
                value={m.slowdownWindowMinutes}
                min={5}
                max={1440}
                onChange={(v) => put({ slowdownWindowMinutes: v })}
                disabled={off || !m.slowdownEnabled}
              />
            </div>
            <Toggle
              label="Show typing or recording before each send"
              info="On, the receiver sees typing for a moment before a message."
              help="Text shows typing for as long as it would take to type. Voice notes show recording for their length."
              checked={m.humanLike.enabled}
              disabled={off}
              onChange={(v) => human({ enabled: v })}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <Num
                label="Shortest typing time (ms)"
                value={m.humanLike.minMs}
                min={300}
                max={60000}
                onChange={(v) => human({ minMs: v })}
                disabled={off || !m.humanLike.enabled}
              />
              <Num
                label="Longest typing time (ms)"
                value={m.humanLike.maxMs}
                min={1000}
                max={120000}
                onChange={(v) => human({ maxMs: v })}
                disabled={off || !m.humanLike.enabled}
              />
              <Num
                label="Typing speed"
                helper="1 is average."
                value={m.humanLike.speed}
                min={0.25}
                max={4}
                step={0.25}
                onChange={(v) => human({ speed: v })}
                disabled={off || !m.humanLike.enabled}
              />
            </div>
            <Num
              label="Refuse the same message to the same person for (seconds)"
              helper="0 turns the rule off."
              value={m.duplicateWindowSeconds}
              min={0}
              max={86400}
              onChange={(v) => put({ duplicateWindowSeconds: v })}
              disabled={off}
            />
            <Toggle
              label="Refuse identical content to many different people"
              info="On, bulk copies are refused. This helps protect your number."
              checked={m.bulkEnabled}
              disabled={off}
              onChange={(v) => put({ bulkEnabled: v })}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Num
                label="Different people allowed"
                value={m.bulkMaxRecipients}
                min={2}
                max={1000}
                onChange={(v) => put({ bulkMaxRecipients: v })}
                disabled={off || !m.bulkEnabled}
              />
              <Num
                label="Inside this many minutes"
                value={m.bulkWindowMinutes}
                min={1}
                max={1440}
                onChange={(v) => put({ bulkWindowMinutes: v })}
                disabled={off || !m.bulkEnabled}
              />
            </div>
          </>
        );
      }}
    </SectionCard>
  );
}

export function LimitsCard({ view }: { view: SettingsView }) {
  return (
    <SectionCard
      title="Request limits"
      description="How many requests are accepted each minute before the service answers 429."
      view={view}
      build={(d) => ({ security: d.security })}
    >
      {(d, set, off) => {
        const s = d.security;
        const put = (patch: Partial<Settings['security']>) =>
          set({ ...d, security: { ...s, ...patch } });
        return (
          <div className="grid gap-4 sm:grid-cols-2">
            <Num
              label="Public pages, per address"
              value={s.publicPerMinute}
              min={5}
              max={10000}
              onChange={(v) => put({ publicPerMinute: v })}
              disabled={off}
            />
            <Num
              label="Sign in, per address"
              value={s.signInPerMinute}
              min={3}
              max={1000}
              onChange={(v) => put({ signInPerMinute: v })}
              disabled={off}
            />
            <Num
              label="Signed in dashboard, per user"
              value={s.userPerMinute}
              min={30}
              max={100000}
              onChange={(v) => put({ userPerMinute: v })}
              disabled={off}
            />
            <Num
              label="API calls, per key"
              value={s.apiKeyPerMinute}
              min={30}
              max={100000}
              onChange={(v) => put({ apiKeyPerMinute: v })}
              disabled={off}
            />
            <Num
              label="Messages accepted, per session"
              value={s.sessionSendPerMinute}
              min={1}
              max={10000}
              onChange={(v) => put({ sessionSendPerMinute: v })}
              disabled={off}
            />
          </div>
        );
      }}
    </SectionCard>
  );
}
