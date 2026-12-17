# Getting started

This page takes you from nothing to a linked number that sends a first message. Pick **Docker** or **plain Node.js** for steps 1 and 2, then follow steps 3 to 7 either way. Each step says what you should see when it worked.

You need: a PostgreSQL database (Docker brings its own), the phone that has the WhatsApp number, and an address your phone can reach only if you use webhooks later. Allow a few minutes.

## 1. Get the code

```
git clone <repository-url> allovwapp
cd allovwapp
```

You should see the folders `server`, `web`, `shared`, `docs` and the files `.env.example` and `package.json`.

## 2a. Start with Docker

```
cp .env.example .env
```

Open `.env` and set four values: `ENCRYPTION_KEY` (create one with `openssl rand -hex 32`), `ADMIN_USERNAME`, `ADMIN_PASSWORD` (12 characters or more) and `POSTGRES_PASSWORD`. Leave `DATABASE_URL` and `DATABASE_SSL`: Compose sets them for the bundled database.

```
docker compose up -d
docker compose ps
```

You should see `db` healthy and `app` starting, then healthy after about 40 seconds. More in [DOCKER.md](DOCKER.md).

## 2b. Start with plain Node.js

You need Node.js 22 and a PostgreSQL database.

```
createdb allov
npm install
```

`npm install` also builds the dashboard and the server. Create a file named `.env` with these lines (the angle brackets are for you to fill in):

```
DATABASE_URL=postgresql://user:password@localhost:5432/allov
DATABASE_SSL=off
ENCRYPTION_KEY=<output of: openssl rand -hex 32>
ADMIN_USERNAME=owner
ADMIN_PASSWORD=<at least 12 characters>
```

Use `DATABASE_SSL=off` only when the database is on the same machine or a trusted private network. For a hosted database leave it out. Then start the service:

```
node --env-file=.env server/dist/main.js
```

The log shows `AllovWapp ... listening on port 3000`, `Database connected`, `Database schema updated: ...` and `Owner account ready`. Nothing else is needed. The full list of settings is in [ENVIRONMENT.md](ENVIRONMENT.md).

## 3. Check that it is healthy

```
curl http://localhost:3000/health
```

You should get `{"status":"ok","version":"...","database":"ready"}`. If the database is not reachable the answer says so, and [TROUBLESHOOTING.md](TROUBLESHOOTING.md) lists the usual causes.

## 4. Sign in

Open `http://localhost:3000/app/login` and sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD`. You should land on the Overview with a "Get started" checklist.

## 5. Link your number

1. Go to **Sessions**, choose **Add session** and give it a name such as `shop`.
2. Open the session and start linking. Choose **QR code** or **Link with phone number instead** (a pairing code).
3. On the phone, open WhatsApp, go to **Linked devices**, then **Link a device**. Scan the QR code, or choose to link with a phone number and type the 8 character code.

You should see the session change to **Connected** within a few seconds, and your number appears under Details. WhatsApp allows four linked devices per number, so a full list must be cleared first. If linking fails, see "Cannot link a number" in [TROUBLESHOOTING.md](TROUBLESHOOTING.md). This step needs your phone, so it is the one thing no automatic check covers.

## 6. Create an API key

Go to **API keys**, choose **Create API key**, give it a name and the permissions `sessions:read` and `messages:send`, then copy the key. It starts with `allov_` and is shown once.

## 7. Send the first message

```
export ALLOV_URL=http://localhost:3000
export ALLOV_KEY=allov_...            # the key you copied
export SESSION_ID=...                 # the id in the session page address

curl -X POST "$ALLOV_URL/api/v1/sessions/$SESSION_ID/messages" \
  -H "Authorization: Bearer $ALLOV_KEY" \
  -H "Content-Type: application/json" \
  -d '{"to": "254712345678", "type": "text", "text": "Hello from AllovWapp"}'
```

Use a real number in international format, digits only. You should get `202` and a message with `"status": "queued"`. Within seconds the phone receives it, and **Messages** in the dashboard shows it moving from sent to delivered to read. Sending the same text to the same person again within 60 seconds is refused with `409 duplicate_message`, on purpose.

## What next

- Receive replies: add a webhook under **Webhooks** ([API.md](API.md), [GATEWAY.md](GATEWAY.md)).
- Team and guests: [ROLES.md](ROLES.md), [MEMBERS.md](MEMBERS.md).
- Protect the number: [NUMBER-SAFETY.md](NUMBER-SAFETY.md).
- Deleted messages: [DELETED-MESSAGES.md](DELETED-MESSAGES.md).
- Automations: [FLOWS.md](FLOWS.md), the n8n nodes in [../n8n/README.md](../n8n/README.md), and AI assistants in [MCP.md](MCP.md).
- Going live: [DEPLOYMENT.md](DEPLOYMENT.md), [SECURITY.md](SECURITY.md), [DATABASE.md](DATABASE.md).
- Something wrong: [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
