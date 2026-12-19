import { MongoClient, Db } from "mongodb";
import { env } from "./env.js";

export const client = new MongoClient(env.mongoUri);
let db: Db;

export async function connectDB() {
    await client.connect();
    db = client.db("bechedaw");
    console.log("MongoDB connected");
    return db;
}

export function getDB() {
    if (!db) throw new Error("Database not initialized");
    return db;
}