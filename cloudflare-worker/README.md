# Vapour Client Version Discovery Worker

Lightweight Cloudflare Worker exposing `GET /api/versions` backed directly by a Cloudflare R2 bucket binding under `launcher/versions/`.

## Setup & Deployment

1. Configure your R2 bucket name in `wrangler.toml`:
   ```toml
   [[r2_buckets]]
   binding = "VAPOUR_R2"
   bucket_name = "your-r2-bucket-name"
   ```
2. Ensure `CDN_BASE_URL` matches your public R2 custom domain (default `https://cdn.vapourclient.bond`) and route `cdn.vapourclient.bond/api/versions` to this Worker in Cloudflare Dashboard or `wrangler.toml`.
3. Upload client JARs directly under the bucket prefix:
   ```text
   launcher/versions/vapour-1.21.jar
   launcher/versions/vapour-1.21.1.jar
   launcher/versions/vapour-1.21.4.jar
   launcher/versions/vapour-1.21.11.jar
   ```
4. Deploy with Wrangler (using your Cloudflare OAuth session or `CLOUDFLARE_API_TOKEN`):
   ```bash
   cd cloudflare-worker
   npx wrangler deploy
   ```

## Tests

```bash
cd cloudflare-worker
npm test
```
