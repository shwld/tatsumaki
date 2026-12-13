import type { ManageProjectLabelError } from "../../../application/usecases/manage-project-labels";
import {
  INVALID_LABEL_COLOR_ERROR,
  INVALID_LABEL_NAME_ERROR,
} from "../../../application/usecases/project-label-input";
import { PROJECT_LABEL_DUPLICATE_NAME_ERROR } from "../../../domain/repositories/project-label-repository";

export function toCreateLabelErrorResponse(error: ManageProjectLabelError): {
  message: string;
  status: 400 | 409 | 500;
} {
  if (error === INVALID_LABEL_NAME_ERROR) {
    return { message: "Label name must be 1-50 characters", status: 400 };
  }
  if (error === INVALID_LABEL_COLOR_ERROR) {
    return {
      message: "Color must be a valid hex color (e.g. #ff0000)",
      status: 400,
    };
  }
  if (error === PROJECT_LABEL_DUPLICATE_NAME_ERROR) {
    return { message: "A label with this name already exists", status: 409 };
  }
  return { message: "Failed to create label", status: 500 };
}
