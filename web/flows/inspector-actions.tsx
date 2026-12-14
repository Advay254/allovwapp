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
            info="The chat the flow started from, or another number or group."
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
              info="A number with country code, or a group address."
              value={s(c['recipient'])}
              onChange={(v) => onConfig({ recipient: v })}
              helper="Digits with the country code, or a group address."
            />
          ) : null}
          <PlainSelect
            label="Session"
            info="The linked number this uses. Left empty, it uses the one the flow started from."
            value={s(c['sessionId'])}
            onChange={(v) => onConfig({ sessionId: v })}
            options={sessionOptions}
            helper="Needed when the flow does not start from a chat message."
          />
          <PlainSelect
            label="Type"
            info="What kind of message is sent."
            value={type}
            onChange={(v) => onConfig({ type: v })}
            options={SENDABLE_TYPES.map((t): [string, string] => [t, t])}
          />
          {type === 'text' || media ? (
            <TemplateField
              multiline
              label={media ? 'Caption' : 'Message'}
              info="The text that is sent. It can use data from earlier steps."
              value={s(c['text'])}
              onChange={(v) => onConfig({ text: v })}
            />
          ) : null}
          {type === 'sticker' ? (
            <>
              <PlainSelect
                label="Make the sticker from"
                info="Where the picture or video comes from."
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
                  info="A public web address of the file."
                  value={s(c['url'])}
                  onChange={(v) => onConfig({ url: v })}
                  helper="A public https address. JPEG, PNG, WebP, GIF, or MP4 for an animated sticker."
                />
              ) : null}
              <TemplateField
                label="Pack name (optional)"
                info="Shown when someone views the sticker details."
                value={s(c['stickerPack'])}
                onChange={(v) => onConfig({ stickerPack: v })}
              />
              <TemplateField
                label="Author name (optional)"
                info="Shown under the sticker pack name."
                value={s(c['stickerAuthor'])}
                onChange={(v) => onConfig({ stickerAuthor: v })}
              />
            </>
          ) : null}
          {media ? (
            <TemplateField
              label="File address"
              info="A public web address. The file is downloaded and sent."
              value={s(c['url'])}
              onChange={(v) => onConfig({ url: v })}
              helper="A public https address."
            />
          ) : null}
          {type === 'document' ? (
            <TemplateField
              label="File name"
              info="The name the receiver sees."
              value={s(c['fileName'])}
              onChange={(v) => onConfig({ fileName: v })}
            />
          ) : null}
          {type === 'location' ? (
            <>
              <TemplateField
                label="Latitude"
                info="The north to south position, as a number."
                value={s(c['latitude'])}
                onChange={(v) => onConfig({ latitude: v })}
              />
              <TemplateField
                label="Longitude"
                info="The east to west position, as a number."
                value={s(c['longitude'])}
                onChange={(v) => onConfig({ longitude: v })}
              />
              <TemplateField
                label="Place name"
                info="Shown on the location card."
                value={s(c['placeName'])}
                onChange={(v) => onConfig({ placeName: v })}
              />
            </>
          ) : null}
          {type === 'contact' ? (
            <>
              <TemplateField
                label="Contact name"
                info="The name on the contact card."
                value={s(c['contactName'])}
                onChange={(v) => onConfig({ contactName: v })}
              />
              <TemplateField
                label="Contact phone"
                info="The number on the contact card, with country code."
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
            info="One emoji added to a message."
            value={s(c['emoji'])}
            onChange={(v) => onConfig({ emoji: v })}
            helper="One emoji."
          />
          <PlainSelect
            label="React to"
            info="Which message gets the reaction."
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
              info="The id of the message, usually from an earlier step."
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
            info="Later steps read the value by this name."
            value={s(c['name'])}
            onChange={(v) => onConfig({ name: v })}
            helper="Letters, digits and underscores. Read it later as vars.name."
          />
          <TemplateField
            multiline
            label="Value"
            info="The content to keep. It can use data from earlier steps."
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
            info="GET reads data. The others change something on the other service."
            value={s(c['method']) || 'GET'}
            onChange={(v) => onConfig({ method: v })}
            options={['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m): [string, string] => [m, m])}
          />
          <TemplateField
            label="Web address"
            info="The public address that is called."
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
              info="The data sent with the request."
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
