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

## method 2 Run with Docker

Install Docker, then create a `.env` file in the project directory with the settings needed for your environment. For example:

```env
DATABASE_URL=postgresql://<username>:<password>@<host>:5432/<database>?sslmode=require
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

Cloudinary settings are needed for image uploads. Keep `.env` private; do not commit credentials. Build and run the container:

For Google sign-in, register `${APP_URL}/api/auth/google/callback` as an authorized redirect URI in Google Cloud Console. SMTP sends account confirmation links. Without SMTP, development prints the link in the server log; production skips email confirmation if SMTP is not configured.

```bash
docker build -t pakalale .
docker run --rm --name pakalale --env-file .env -p 3000:3000 pakalale
```

Open [http://localhost:3000](http://localhost:3000). The container runs the production build and custom server, including Socket.IO. The PostgreSQL server must be reachable at `DATABASE_URL`; `localhost` inside the container refers to the container itself, not the host machine.
