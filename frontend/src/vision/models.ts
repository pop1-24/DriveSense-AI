import { FaceLandmarker, ObjectDetector } from '@mediapipe/tasks-vision';
import loader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import binary from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';

const files = {wasmLoaderPath:loader,wasmBinaryPath:binary};
const endpoint = 'https://storage.googleapis.com/mediapipe-models/';

export function createFaceModel() {
  return FaceLandmarker.createFromOptions(files, {
    baseOptions:{modelAssetPath:endpoint+'face_landmarker/face_landmarker/float16/1/face_landmarker.task',delegate:'CPU'},
    runningMode:'VIDEO', numFaces:2, outputFacialTransformationMatrixes:true,
  });
}

export function createPhoneModel() {
  return ObjectDetector.createFromOptions(files, {
    baseOptions:{modelAssetPath:endpoint+'object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite',delegate:'CPU'},
    runningMode:'VIDEO', scoreThreshold:.1, categoryAllowlist:['cell phone'],maxResults:5,
  });
}
