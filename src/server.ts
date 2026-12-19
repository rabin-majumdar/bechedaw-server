import app from "./app.js";
import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";

connectDB()
    .then(() => app.listen(env.port, () => console.log(`Server on :${env.port}`)))
    .catch((err) => {
        console.error("Failed to start server", err);
        process.exit(1);
    });