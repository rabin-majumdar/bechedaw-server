import Stripe from "stripe";
import { env } from "./env.js";
import { AppError } from "../middlewares/errorHandler.js";

let client: Stripe | null = null;

export function getStripe() {
    if (!env.stripeKey) throw new AppError(503, "Payments are not configured yet");
    if (!client) client = new Stripe(env.stripeKey);
    return client;
}

export function toStripeAmount(bdt: number) {
    if (env.stripeCurrency === "bdt") return Math.round(bdt * 100);
    return Math.max(50, Math.round((bdt / env.bdtPerUsd) * 100));
}