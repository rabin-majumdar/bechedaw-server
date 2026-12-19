import { ObjectId } from "mongodb";
import { AppError } from "../middlewares/errorHandler.js";

export function toObjectId(id: string, label = "id") {
    if (!ObjectId.isValid(id)) throw new AppError(400, `Invalid ${label}`);
    return new ObjectId(id);
}