export interface ConflictResolutionResult {
  success: boolean;
  resolvedContent?: string;
  error?: string;
  conflictDetails?: ConflictDetails[];
}

export interface ConflictDetails {
  fileName: string;
  conflictMarkers: ConflictMarker[];
  resolution?: string;
}

export interface ConflictMarker {
  startLine: number;
  endLine: number;
  ourChanges: string;
  theirChanges: string;
  base?: string;
}

export interface PullRequestInfo {
  owner: string;
  repo: string;
  number: number;
  headBranch: string;
  baseBranch: string;
  title: string;
  body: string;
}