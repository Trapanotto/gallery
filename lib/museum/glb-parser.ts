import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Imported on the first streamed model, after the entrance has been drawn.
export const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
