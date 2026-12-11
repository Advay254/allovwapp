import { SENDABLE_TYPES } from '@allov/shared';
import { KeyValueList, NumberField, PlainSelect, TemplateField } from './flow-fields';
import { list, n, s, type BodyProps } from './inspector-shared';

export function ActionBody({ node, ctx, onConfig }: BodyProps) {
  const c = node.config;
  const sessionOptions: Array<[string, string]> = [
    ['', 'The session that started the flow'],
    ...ctx.sessions.map((x): [string, string] => [x.id, x.name]),
  ];
  switch (node.type) {
    case 'action.send': {
      const type = s(c['type']) || 'text';
      const media = ['image', 'video', 'document', 'audio', 'voice'].includes(type);
      return (
        <>
          <PlainSelect
            label="Send to"
            value={s(c['to']) || 'chat'}
            onChange={(v) => onConfig({ to: v })}
            options={[
              ['chat', 'The same chat'],
              ['custom', 'A number or group'],
            ]}
          />
          {c['to'] === 'custom' ? (
            <TemplateField
              label="Recipient"
              value={s(c['recipient'])}
              onChange={(v) => onConfig({ recipient: v })}
              helper="Digits with the country code, or a group address."
            />
          ) : null}
          <PlainSelect
            label="Session"
            value={s(c['sessionId'])}
            onChange={(v) => onConfig({ sessionId: v })}
            options={sessionOptions}
            helper="Needed when the flow does not start from a chat message."
          />
          <PlainSelect
            label="Type"
            value={type}
            onChange={(v) => onConfig({ type: v })}
            options={SENDABLE_TYPES.map((t): [string, string] => [t, t])}
          />
          {type === 'text' || media ? (
            <TemplateField
              multiline
              label={media ? 'Caption' : 'Message'}
              value={s(c['text'])}
              onChange={(v) => onConfig({ text: v })}
            />
          ) : null}
          {type === 'sticker' ? (
            <>
              <PlainSelect
                label="Make the sticker from"
                value={s(c['source']) || 'url'}
                onChange={(v) => onConfig({ source: v })}
                options={[
                  ['url', 'A picture or video address'],
                  ['quoted', 'The picture or video that was replied to'],
                  ['trigger', 'The picture or video in the message that started the flow'],
                ]}
              />
              {(s(c['source']) || 'url') === 'url' ? (
                <TemplateField
                  label="Picture or video address"
                  value={s(c['url'])}
                  onChange={(v) => onConfig({ url: v })}
                  helper="A public https address. JPEG, PNG, WebP, GIF, or MP4 for an animated sticker."
                />
              ) : null}
              <TemplateField
                label="Pack name (optional)"
                value={s(c['stickerPack'])}
                onChange={(v) => onConfig({ stickerPack: v })}
              />
              <TemplateField
                label="Author name (optional)"
                value={s(c['stickerAuthor'])}
                onChange={(v) => onConfig({ stickerAuthor: v })}
              />
            </>
          ) : null}
          {media ? (
            <TemplateField
              label="File address"
              value={s(c['url'])}
              onChange={(v) => onConfig({ url: v })}
              helper="A public https address."
            />
          ) : null}
          {type === 'document' ? (
            <TemplateField
              label="File name"
              value={s(c['fileName'])}
              onChange={(v) => onConfig({ fileName: v })}
            />
          ) : null}
          {type === 'location' ? (
            <>
              <TemplateField
                label="Latitude"
                value={s(c['latitude'])}
                onChange={(v) => onConfig({ latitude: v })}
              />
              <TemplateField
                label="Longitude"
                value={s(c['longitude'])}
                onChange={(v) => onConfig({ longitude: v })}
              />
              <TemplateField
                label="Place name"
                value={s(c['placeName'])}
                onChange={(v) => onConfig({ placeName: v })}
              />
            </>
          ) : null}
          {type === 'contact' ? (
            <>
              <TemplateField
                label="Contact name"
                value={s(c['contactName'])}
                onChange={(v) => onConfig({ contactName: v })}
              />
              <TemplateField
                label="Contact phone"
                value={s(c['contactPhone'])}
                onChange={(v) => onConfig({ contactPhone: v })}
              />
            </>
          ) : null}
          <p className="text-sm text-muted">
            Sent through the normal send path, so the duplicate, bulk and pacing rules in Settings
            apply.
          </p>
        </>
      );
    }
    case 'action.react':
      return (
        <>
          <TemplateField
            label="Reaction"
            value={s(c['emoji'])}
            onChange={(v) => onConfig({ emoji: v })}
            helper="One emoji."
          />
          <PlainSelect
            label="React to"
            value={s(c['target']) || 'trigger'}
            onChange={(v) => onConfig({ target: v })}
            options={[
              ['trigger', 'The message that started the flow'],
              ['custom', 'Another message'],
            ]}
          />
          {c['target'] === 'custom' ? (
            <TemplateField
              label="Message id"
              value={s(c['messageId'])}
              onChange={(v) => onConfig({ messageId: v })}
            />
          ) : null}
        </>
      );
    case 'action.mark_read':
      return <p className="text-sm text-muted">Marks the chat as read on WhatsApp.</p>;
    case 'action.set_variable':
      return (
        <>
          <TemplateField
            label="Variable name"
            value={s(c['name'])}
            onChange={(v) => onConfig({ name: v })}
            helper="Letters, digits and underscores. Read it later as vars.name."
          />
          <TemplateField
            multiline
            label="Value"
            value={s(c['value'])}
            onChange={(v) => onConfig({ value: v })}
          />
        </>
      );
    case 'action.wait':
      return (
        <NumberField
          label="Seconds to wait"
          value={n(c['seconds'], 5)}
          min={1}
          max={86400}
          onChange={(v) => onConfig({ seconds: v })}
        />
      );
    case 'action.wait_reply':
      return (
        <>
          <NumberField
            label="Wait up to (seconds)"
            value={n(c['timeoutSeconds'], 300)}
            min={1}
            max={86400}
            onChange={(v) => onConfig({ timeoutSeconds: v })}
          />
          <p className="text-sm text-muted">
            Follow Reply when the same chat writes back. Follow No reply when the time runs out. The
            waiting counts toward the flow's run time limit.
          </p>
        </>
      );
    case 'action.http':
      return (
        <>
          <PlainSelect
            label="Method"
            value={s(c['method']) || 'GET'}
            onChange={(v) => onConfig({ method: v })}
            options={['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m): [string, string] => [m, m])}
          />
          <TemplateField
            label="Web address"
            value={s(c['url'])}
            onChange={(v) => onConfig({ url: v })}
            helper="Private and internal addresses are refused."
          />
          <KeyValueList
            label="Headers"
            keyLabel="Header"
            items={list<{ key: string; value: string }>(c['headers'])}
            onChange={(headers) => onConfig({ headers })}
          />
          {c['method'] && c['method'] !== 'GET' ? (
            <TemplateField
              multiline
              label="Body"
              value={s(c['body'])}
              onChange={(v) => onConfig({ body: v })}
              rows={5}
            />
          ) : null}
          <NumberField
            label="Time limit (seconds)"
            value={n(c['timeoutSeconds'], 15)}
            min={1}
            max={120}
            onChange={(v) => onConfig({ timeoutSeconds: v })}
            helper="Never more than the limit in Settings."
          />
          <p className="text-sm text-muted">
            Put keys in Settings, Flow secrets, and use them as {'{{secrets.NAME}}'} in a header.
          </p>
        </>
      );
    default:
      return null;
  }
}
