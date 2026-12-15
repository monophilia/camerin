import { MeshoptCompression } from "@babylonjs/core/Meshes/Compression/meshoptCompression";
import { MESHOPT_DECODER_URL } from "../../../contract/types";

export const configureMeshoptDecoder = (): void => {
  // @ignore-next-line no-object-mutation
  MeshoptCompression.Configuration = { decoder: { url: MESHOPT_DECODER_URL } };
};
