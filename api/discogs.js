// Vercel Function for /api/discogs. The logic lives in backend/handlers so the
// Express server (local dev, Heroku until cutover) runs the same code.
import handler from "../backend/handlers/discogs.js";

export default handler;
