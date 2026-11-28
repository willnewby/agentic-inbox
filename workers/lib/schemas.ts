// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/**
 * Shared types and Zod schemas for email data.
 *
 * Types (from email-types.ts): used by the agent, MCP server, and route
 * handlers to avoid `as any` casting.
 *
 * Zod schemas: used across route handlers to eliminate duplication.
 */
import { z } from "zod";

// ── TypeScript Interfaces ──────────────────────────────────────────

export interface EmailMetadata {
	id: string;
	subject: string;
	sender: string;
	recipient: string;
	cc?: string | null;
	bcc?: string | null;
	date: string;
	read: boolean;
	starred: boolean;
	in_reply_to?: string | null;
	email_references?: string | null;
	thread_id?: string | null;
	folder_id?: string | null;
	snippet?: string | null;
}

export interface EmailFull extends EmailMetadata {
	body?: string | null;
	message_id?: string | null;
	raw_headers?: string | null;
	attachments?: AttachmentInfo[];
}

export interface AttachmentInfo {
	id: string;
	filename: string;
	mimetype: string;
	size: number;
	content_id?: string | null;
	disposition?: string | null;
}

// ── Limits ─────────────────────────────────────────────────────────

export const MAX_SUBJECT_LENGTH = 998;
export const MAX_BODY_LENGTH = 1024 * 1024; // 1 MiB of HTML or text
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BASE64_LENGTH = 7 * 1024 * 1024; // ~5 MiB decoded
export const MAX_REFERENCES = 50;

// ── Zod Schemas ────────────────────────────────────────────────────

const RecipientFieldSchema = z.union([
	z.string().email(),
	z.array(z.string().email()).min(1).max(100),
]);

/**
 * Message IDs are interpolated into `In-Reply-To` / `References` headers.
 * Reject whitespace, CR/LF, and angle brackets so a value cannot break out
 * of the `<...>` wrapper or inject an additional header. UUIDs are accepted
 * because emails without a Message-ID header are threaded by internal ID.
 */
export const MessageIdSchema = z
	.string()
	.trim()
	.min(1)
	.max(MAX_SUBJECT_LENGTH)
	.regex(/^[^<>\s\r\n]+$/, "Invalid message ID");

const Base64Schema = z
	.string()
	.max(MAX_ATTACHMENT_BASE64_LENGTH)
	.regex(/^[A-Za-z0-9+/]*={0,2}$/, "Invalid base64 attachment content")
	.refine((value) => value.length % 4 === 0, "Invalid base64 attachment length");

const ForwardingSettingsSchema = z
	.object({
		enabled: z.boolean().optional(),
		email: z.string().email().or(z.literal("")).optional(),
	})
	.catchall(z.unknown());

const SignatureSettingsSchema = z
	.object({
		enabled: z.boolean().optional(),
		text: z.string().max(10_000).optional(),
		html: z.string().max(50_000).optional(),
	})
	.catchall(z.unknown());

const AutoReplySettingsSchema = z
	.object({
		enabled: z.boolean().optional(),
		subject: z.string().max(MAX_SUBJECT_LENGTH).optional(),
		message: z.string().max(10_000).optional(),
	})
	.catchall(z.unknown());

/**
 * Per-mailbox settings. `agentSystemPrompt` is fed directly to the model as
 * the system prompt, so it is length-bounded and type-checked here rather
 * than being accepted as an arbitrary JSON blob.
 */
export const MailboxSettingsSchema = z
	.object({
		fromName: z.string().max(200).optional(),
		agentSystemPrompt: z.string().max(8_000).optional(),
		forwarding: ForwardingSettingsSchema.optional(),
		signature: SignatureSettingsSchema.optional(),
		autoReply: AutoReplySettingsSchema.optional(),
	})
	.catchall(z.unknown());

export const ErrorResponseSchema = z.object({
	error: z.string(),
});

export const SendEmailRequestSchema = z
	.object({
		to: RecipientFieldSchema,
		cc: RecipientFieldSchema.optional(),
		bcc: RecipientFieldSchema.optional(),
		from: z.union([
			z.string().email(),
			z.object({ email: z.string().email(), name: z.string().max(200) }),
		]),
		subject: z.string().max(MAX_SUBJECT_LENGTH),
		html: z.string().max(MAX_BODY_LENGTH).optional(),
		text: z.string().max(MAX_BODY_LENGTH).optional(),
		attachments: z
			.array(
				z.object({
					content: Base64Schema,
					filename: z.string().min(1).max(255),
					type: z.string().max(255),
					disposition: z.enum(["attachment", "inline"]),
					contentId: z.string().max(MAX_SUBJECT_LENGTH).optional(),
				}),
			)
			.max(MAX_ATTACHMENTS)
			.optional(),
		in_reply_to: MessageIdSchema.optional(),
		references: z.array(MessageIdSchema).max(MAX_REFERENCES).optional(),
		thread_id: z.string().max(MAX_SUBJECT_LENGTH).optional(),
	})
	.refine((data) => data.html || data.text, {
		message: "Either 'html' or 'text' must be provided",
	});

export const SendEmailResponseSchema = z.object({
	id: z.string(),
	status: z.string(),
});
