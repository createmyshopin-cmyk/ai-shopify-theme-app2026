import * as fs from 'fs';
import * as path from 'path';

export interface ThemeFile {
  filename: string;
  content: string; // Base64 encoded representation
}

const ALLOWED_THEME_FOLDERS = [
  'layout',
  'sections',
  'snippets',
  'templates',
  'config',
  'assets',
  'locales',
  'blocks',
];

/**
 * Recursively reads files from a local Shopify theme folder.
 * Filters to ensure files reside within one of the standard folders
 * (layout/, sections/, snippets/, templates/, config/, assets/)
 * and converts content to Base64.
 *
 * @param baseDir Absolute path to the theme root folder.
 * @returns Array of ThemeFile containing relative filename and base64 content.
 */
export function readThemeFilesRecursively(baseDir: string): ThemeFile[] {
  const files: ThemeFile[] = [];

  if (!fs.existsSync(baseDir)) {
    throw new Error(`Base theme directory does not exist: ${baseDir}`);
  }

  function walk(currentDir: string) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        // Calculate the relative path from baseDir and normalize path separators to forward slashes
        const relativePath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
        const pathSegments = relativePath.split('/');
        const rootFolder = pathSegments[0];

        // Ensure the file is inside one of the allowed Shopify theme folders
        if (ALLOWED_THEME_FOLDERS.includes(rootFolder)) {
          // Ignore system, hidden, and desktop configuration files
          if (entry.name.startsWith('.') || entry.name.toLowerCase() === 'desktop.ini' || entry.name.toLowerCase() === 'thumbs.db') {
            continue;
          }

          const fileBuffer = fs.readFileSync(fullPath);
          const base64Content = fileBuffer.toString('base64');
          
          files.push({
            filename: relativePath,
            content: base64Content
          });
        }
      }
    }
  }

  walk(baseDir);
  return files;
}
