# YouTube Integration, OAuth 2.0 & Resumable Publishing

## 1. Scope & Privacy Policy

YouTube Data API v3 and OAuth 2.0 are used **strictly** for user-initiated YouTube operations:
- OAuth 2.0 authentication (`youtube.upload`, `youtube.readonly`, `youtube.force-ssl`).
- Retrieving user channels, playlists, and public channel thumbnails (for local thumbnail style analysis).
- Resumable video upload and custom thumbnail upload.

Zero AI inference runs on YouTube or Google cloud APIs.

---

## 2. Desktop OAuth 2.0 PKCE Loopback (`src/main/services/youtube/youtube-publish.service.ts`)

1. User configures their Google Cloud Desktop OAuth Client ID (and optional Client Secret) in **Settings → YouTube OAuth 2.0 Credentials** (never committed to git).
2. Clicking **Connect YouTube Account** opens an ephemeral `http://127.0.0.1:<port>/oauth2callback` server and launches Google's OAuth consent screen in the system browser using PKCE (`S256`).
3. Tokens (`accessToken`, `refreshToken`, `expiresAt`) are persisted locally in `<userData>/youtube_oauth_tokens.json` and refreshed automatically.
4. **Disconnect** revokes the active token and deletes local token storage.

---

## 3. Resumable Upload & Metadata Compliance

- Uses `POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status` followed by 8 MB `PUT` chunks (`Content-Range`, `308 Resume Incomplete` tracking) persisted in `youtube_uploads`.
- Supports all publishing fields: Title, Description, Tags, Category, Privacy (`public` / `private` / `unlisted`), `madeForKids`, Playlist insertion, `allowEmbedding`, `notifySubscribers`, `license`, Custom Thumbnail upload, and `containsSyntheticMedia`.
- **Synthetic Media Disclosure Policy**: `containsSyntheticMedia` defaults to `false`. Assisting with highlight discovery or metadata generation locally does **not** make gameplay clips AI-generated content.
- **Confirmation Guarantee**: Upload status only becomes `Uploaded` / `completed` after YouTube returns a confirmed `videoId`.
