import { Hono } from "hono";
import { signedIn, type SignedIn } from "../rest/authentication";
import { railsErrorResponse } from "../rest/rails-params";
import { createDirectUpload } from "./direct-uploads";
import { abortMultipartUpload, completeMultipartUpload, signPart, startMultipartUpload } from "./multipart-uploads";
import { importPlaylist } from "./playlists";
import { importSubtitle } from "./subtitles";
import { importTrack } from "./tracks";
import { importVideo } from "./videos";
import { failWork, listWork, reportWork } from "../work/endpoints";
import { runEnrichment } from "../enrichment/endpoints";

// /api/import: what the bin/import_* commands and Rails' push rake tasks send. User routes need
// a token (API::Import::BaseController is API::V1::BaseController); enrichment runs use their own operator token.
export const importApi = new Hono<SignedIn>();
importApi.onError(railsErrorResponse);

importApi.post("/tracks", signedIn, importTrack);
importApi.post("/playlists", signedIn, importPlaylist);
importApi.post("/videos", signedIn, importVideo);
importApi.post("/videos/:video_id/subtitles", signedIn, importSubtitle);
importApi.post("/direct_uploads", signedIn, createDirectUpload);
importApi.post("/multipart_upload", signedIn, startMultipartUpload);
importApi.delete("/multipart_upload", signedIn, abortMultipartUpload);
importApi.post("/multipart_upload/parts", signedIn, signPart);
importApi.post("/multipart_upload/completion", signedIn, completeMultipartUpload);

// The Mac worker's pending work (src/work), which Rails has no route for.
importApi.get("/work", signedIn, listWork);
importApi.post("/work/:id", signedIn, reportWork);
importApi.post("/work/:id/failure", signedIn, failWork);
importApi.post("/enrichment/run", runEnrichment);
