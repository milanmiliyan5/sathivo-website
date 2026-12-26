import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const git = (args, cwd) => execFileSync('git', args, {cwd, encoding:'utf8', maxBuffer: 32*1024*1024});
const names = value => value.split('\0').filter(Boolean);

// Deliberately exclude repository administration, backend, database migrations,
// deployment settings, package metadata and environment-specific JS config.
export function isWebsiteFile(path) {
  if (/(^|\/)[.]/.test(path) || /(?:^|\/)[^/]*config\.(?:js|json)$/i.test(path)) return false;
  if (/^(?:js|assets)\//.test(path)) return true;
  return /^[^/]+\.(?:html|css|js|webmanifest)$/i.test(path) ||
    /^(?:manifest\.json|robots\.txt|sitemap\.xml|ads\.txt)$/.test(path);
}

export function prepareRollback({cwd=process.cwd(), target, apply=false}) {
  if (!/^[0-9a-f]{40}$/.test(target ?? '')) throw new Error('Enter the full 40-character main-branch commit SHA.');
  if (git(['status','--porcelain'],cwd).trim()) throw new Error('Rollback requires a clean checkout.');
  const head = git(['rev-parse','HEAD'],cwd).trim();
  // Only published main history, never an arbitrary feature branch or a tag.
  const mainHistory = git(['rev-list','--first-parent','HEAD'],cwd).trim().split('\n');
  if (!mainHistory.includes(target)) throw new Error('Target must be on the current main first-parent history.');
  const changed = names(git(['diff','--name-only','--no-renames','-z',target,head],cwd));
  const restore = changed.filter(isWebsiteFile);
  const excluded = changed.filter(path=>!isWebsiteFile(path));
  if (apply && restore.length) {
    // Avoid pathspec magic and command interpolation; restore only named tracked paths.
    git(['--literal-pathspecs','restore','--source='+target,'--staged','--worktree','--',...restore],cwd);
    const staged = names(git(['diff','--cached','--name-only','--no-renames','-z'],cwd)).sort();
    if (JSON.stringify(staged)!==JSON.stringify([...restore].sort())) throw new Error('Unexpected staged paths. Do not publish.');
  }
  return {head,target,restore,excluded};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plan = prepareRollback({target:process.env.ROLLBACK_TARGET,apply:process.env.ROLLBACK_APPLY==='true'});
  console.log(JSON.stringify(plan,null,2));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,'changed='+(plan.restore.length>0)+'\n');
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      '### Website rollback plan\n\nCurrent: `'+plan.head+'`\n\nTarget: `'+plan.target+'`\n\nWebsite paths: '+plan.restore.length+'; excluded paths: '+plan.excluded.length+'.\n\n'+
      'Database, backend, workflow, configuration and other excluded files stay at current versions. Older website code may still be incompatible with the current backend. Review the changed files and wait for PR CI before merging.\n');
  }
}
