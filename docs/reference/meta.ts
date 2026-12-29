import { defineMeta } from "blume";

// Blume strips the leading numeric prefix from the OpenAPI "3D" tag folder (`3-d` -> `d`).
export default defineMeta({
  pages: ["index", "images", "videos", "audio", "d", "files", "models", "jobs", "wallet"],
});
