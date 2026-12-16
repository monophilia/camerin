import { createPlatform } from "../platform";
import { startRenderer } from "./start";

export const start = (): Promise<void> => startRenderer({ createPlatform });

void start();
