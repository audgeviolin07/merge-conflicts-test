import { ConflictMarker, ConflictDetails } from '../types';
import logger from '../utils/logger';

export class ConflictDetector {
  private static readonly CONFLICT_START = '<<<<<<<';
  private static readonly CONFLICT_MIDDLE = '=======';
  private static readonly CONFLICT_END = '>>>>>>>';

  static detectConflicts(content: string, fileName: string): ConflictDetails | null {
    const lines = content.split('\n');
    const conflictMarkers: ConflictMarker[] = [];
    let inConflict = false;
    let conflictStart = -1;
    let middleLine = -1;
    let ourChanges: string[] = [];
    let theirChanges: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (line.startsWith(this.CONFLICT_START)) {
        inConflict = true;
        conflictStart = i;
        ourChanges = [];
        theirChanges = [];
      } else if (inConflict && line.startsWith(this.CONFLICT_MIDDLE)) {
        middleLine = i;
      } else if (inConflict && line.startsWith(this.CONFLICT_END)) {
        if (conflictStart !== -1 && middleLine !== -1) {
          conflictMarkers.push({
            startLine: conflictStart,
            endLine: i,
            ourChanges: ourChanges.join('\n'),
            theirChanges: theirChanges.join('\n'),
          });
        }
        inConflict = false;
        conflictStart = -1;
        middleLine = -1;
      } else if (inConflict) {
        if (middleLine === -1) {
          ourChanges.push(line);
        } else {
          theirChanges.push(line);
        }
      }
    }

    if (conflictMarkers.length === 0) {
      return null;
    }

    return {
      fileName,
      conflictMarkers,
    };
  }

  static hasConflictMarkers(content: string): boolean {
    return content.includes(this.CONFLICT_START) && 
           content.includes(this.CONFLICT_MIDDLE) && 
           content.includes(this.CONFLICT_END);
  }

  static extractConflictContext(
    content: string, 
    marker: ConflictMarker, 
    contextLines: number = 5
  ): string {
    const lines = content.split('\n');
    const startContext = Math.max(0, marker.startLine - contextLines);
    const endContext = Math.min(lines.length - 1, marker.endLine + contextLines);
    
    return lines.slice(startContext, endContext + 1).join('\n');
  }

  static applyResolution(
    content: string,
    marker: ConflictMarker,
    resolution: string
  ): string {
    const lines = content.split('\n');
    const resolutionLines = resolution.split('\n');
    
    lines.splice(
      marker.startLine,
      marker.endLine - marker.startLine + 1,
      ...resolutionLines
    );
    
    return lines.join('\n');
  }
}