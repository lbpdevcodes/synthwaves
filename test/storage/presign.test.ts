import { describe, expect, it } from "vitest";
import { presign } from "../../src/storage/presign";

// The presigned GET in AWS's "Authenticating Requests: Using Query Parameters (AWS Signature Version 4)".
describe("presign", () => {
  it("signs a GET in the query string exactly as AWS's documented example does", async () => {
    const url = await presign(new URL("https://examplebucket.s3.amazonaws.com/test.txt"), {
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      region: "us-east-1",
      now: new Date("2013-05-24T00:00:00Z"),
      expiresIn: 86400,
    });

    expect(url.searchParams.get("X-Amz-Credential")).toBe("AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request");
    expect(url.searchParams.get("X-Amz-Signature")).toBe(
      "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });
});
