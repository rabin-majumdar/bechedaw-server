import { MongoClient, Db } from "mongodb";
import { env } from "./env.js";

export const client = new MongoClient(env.mongoUri, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 8000,
});
let db: Db;
let connecting: Promise<Db> | null = null;

export function connectDB() {
    if (!connecting) {
        connecting = client
            .connect()
            .then(() => {
                db = client.db("bechedaw");
                console.log("MongoDB connected");
                return db;
            })
            .catch((err) => {
                connecting = null;
                throw err;
            });
    }
    return connecting;
}

export function getDB() {
    if (!db) throw new Error("Database not initialized");
    return db;
}