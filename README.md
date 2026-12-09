# Pakalale

Create a local `.env` file for PostgreSQL and the services you enable. Never commit credentials.

## Run Locally
## method 1

Install [Node.js 20](https://nodejs.org/)
```bash
## first run
npm ci
## then
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The relational database is PostgreSQL via Prisma. Set `DATABASE_URL` to your PostgreSQL connection string before starting the app. For image uploads, configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.

Initialize or update the database with Prisma, then add baseline location/platform configuration:

```bash
npm run db:validate
npm run db:generate
npx prisma migrate deploy
npm run db:seed
```

The seed command creates the Lusaka → CBD location hierarchy and its market locations. Provision administrator accounts separately with `npm run db:create-admin` and the `ADMIN_SEED_*` environment variables.

## Environment variables

The app runs on Vercel with Supabase for PostgreSQL and Realtime. Copy the values
from the Supabase dashboard into `.env` for local development:

```env
# Supabase — database (pooled for the app, direct for migrations)
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require
DIRECT_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require

# Supabase — realtime (private channels)
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
SUPABASE_JWT_SECRET=<project JWT secret>

NEXTAUTH_SECRET=replace-with-a-random-secret
APP_URL=https://your-domain.example
GOOGLE_CLIENT_ID=your-google-oauth-client-id
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
SMTP_HOST=smtp.your-provider.example
SMTP_PORT=587
SMTP_USER=your-smtp-username
SMTP_PASS=your-smtp-password
EMAIL_FROM=Pakalale <no-reply@your-domain.example>
CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_API_KEY=your-api-key
CLOUDINARY_API_SECRET=your-api-secret
```

To enable live chat and presence locally, apply
`supabase/migrations/20261209120000_realtime_authorization.sql` to the project once
and disable "Allow public access" in Realtime Settings. Without
`SUPABASE_JWT_SECRET` the app still runs, but realtime stays off.

Cloudinary settings are needed for image uploads. Keep `.env` private; do not
commit credentials.

For Google sign-in, register `${APP_URL}/api/auth/google/callback` as an authorized redirect URI in Google Cloud Console. SMTP sends account confirmation links. Without SMTP, development prints the link in the server log; production skips email confirmation if SMTP is not configured.

## Deploying

The frontend and API routes deploy to Vercel; Supabase hosts the database and
realtime channels. See [DEPLOY.md](DEPLOY.md) for the full cutover, including the
required environment variables, migrating the database, and retiring the old
EC2 instance.
