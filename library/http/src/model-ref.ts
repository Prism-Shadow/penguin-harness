/**
 * How the API names a model: the provider together with the model id. It lives with the HTTP
 * vocabulary because sessions, Agents, Projects and the model library all name models this way.
 */
export interface ModelRefDto {
  provider: string;
  modelId: string;
}
