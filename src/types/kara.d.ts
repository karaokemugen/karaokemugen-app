import { batchActions } from "../services/karaManagement.ts";

export type BatchActions = typeof batchActions[number];

export interface KaraValidationResult {
	errors: string[];
	warnings: string[];
}
