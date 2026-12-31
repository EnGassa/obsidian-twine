import { describe, expect, it } from "vitest";
import { deleteObject, Fetcher, FetchLikeResponse, PreconditionFailedError, putObject, S3Config } from "../src/store/s3-client";
import { getOrCreateSharedSalt, verifyOrEstablishKeyCheck } from "../src/store/sync-meta";
import { deriveKeys } from "../src/crypto/crypto";
import { FakeS3Bucket } from "./fake-s3-bucket";

function textResponse(status: number, body: string): FetchLikeResponse {
	return {
		ok: status >= 200 && status < 300,
		status,
		headers: { get: () => null, forEach: () => {} },
		arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer,
		text: async () => body,
	};
}

function makeConfig(fetcher: Fetcher): S3Config {
	return {
		endpoint: "https://fake-bucket.example.com",
		region: "auto",
		bucket: "my-bucket",
		accessKeyId: "AKIA_FAKE",
		secretAccessKey: "fake-secret",
		fetcher,
	};
}

describe("deleteObject error handling", () => {
	it("throws PreconditionFailedError on 412", async () => {
		const config = makeConfig(async () => textResponse(412, "Precondition Failed"));
		await expect(deleteObject(config, "some-key")).rejects.toThrow(PreconditionFailedError);
	});

	it("treats 404 as success (object already gone is an acceptable outcome for delete)", async () => {
		const config = makeConfig(async () => textResponse(404, "Not Found"));
		await expect(deleteObject(config, "some-key")).resolves.toBeUndefined();
	});

	it("throws a descriptive error on an unexpected server error (5xx)", async () => {
		const config = makeConfig(async () => textResponse(500, "Internal Server Error"));
		await expect(deleteObject(config, "some-key")).rejects.toThrow(/DELETE.*failed.*500/);
	});

	it("succeeds on 200/204", async () => {
		const config200 = makeConfig(async () => textResponse(200, ""));
		await expect(deleteObject(config200, "some-key")).resolves.toBeUndefined();

		const config204 = makeConfig(async () => textResponse(204, ""));
		await expect(deleteObject(config204, "some-key")).resolves.toBeUndefined();
	});
});

describe("Backblaze B2 conditional writes", () => {
	function b2Config(bucket: FakeS3Bucket): S3Config {
		const config = makeConfig(async (url, init) => {
			if (init.headers["if-match"] || init.headers["if-none-match"]) {
				return textResponse(501, "<Error><Code>NotImplemented</Code></Error>");
			}
			return bucket.fetcher(url, init);
		});
		config.endpoint = "https://s3.us-west-004.backblazeb2.com";
		return config;
	}

	it("creates shared metadata and establishes the key check without unsupported headers", async () => {
		const bucket = new FakeS3Bucket();
		const config = b2Config(bucket);
		const salt = await getOrCreateSharedSalt(config, "passphrase");
		const keys = await deriveKeys("passphrase", salt);
		await verifyOrEstablishKeyCheck(config, keys);
		expect(await getOrCreateSharedSalt(config)).toBe(salt);
		await verifyOrEstablishKeyCheck(config, keys);
		expect(bucket.requestCounts.PUT).toBe(1);
	});

	it("rejects duplicate creates and stale updates or deletes before mutating the object", async () => {
		const bucket = new FakeS3Bucket();
		const config = b2Config(bucket);
		const body = new Uint8Array([1]);
		const first = await putObject(config, "note", body, { ifNoneMatch: "*" });
		await expect(putObject(config, "note", body, { ifNoneMatch: "*" })).rejects.toThrow(PreconditionFailedError);
		const next = await putObject(config, "note", body, { ifMatch: first.etag });
		await expect(putObject(config, "note", body, { ifMatch: first.etag })).rejects.toThrow(PreconditionFailedError);
		await expect(deleteObject(config, "note", first.etag)).rejects.toThrow(PreconditionFailedError);
		expect(bucket.requestCounts.DELETE).toBe(0);
		await deleteObject(config, "note", next.etag);
		await deleteObject(config, "note", next.etag);
		expect(bucket.requestCounts.DELETE).toBe(1);
		await expect(putObject(config, "note", body, { ifMatch: next.etag })).rejects.toThrow(PreconditionFailedError);
		expect(bucket.requestCounts.PUT).toBe(2);
		expect(bucket.hasRawKey("note")).toBe(false);
	});

	it("does not mistake a failed HEAD for an absent object", async () => {
		const config = b2Config(new FakeS3Bucket());
		config.fetcher = async (_url, init) => {
			expect(init.method).toBe("HEAD");
			return textResponse(403, "Access denied");
		};
		await expect(putObject(config, "note", new Uint8Array(), { ifNoneMatch: "*" })).rejects.toThrow(/HEAD.*403/);
	});

	it("keeps native conditions on other endpoints", async () => {
		const bucket = new FakeS3Bucket();
		const config = makeConfig(bucket.fetcher);
		const body = new Uint8Array();
		await putObject(config, "note", body, { ifNoneMatch: "*" });
		await expect(putObject(config, "note", body, { ifNoneMatch: "*" })).rejects.toThrow(PreconditionFailedError);
		await expect(deleteObject(config, "note", "stale")).rejects.toThrow(PreconditionFailedError);
		expect(bucket.requestCounts.HEAD).toBe(0);
	});
});
