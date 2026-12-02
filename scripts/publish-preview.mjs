import { publishPreview } from '../src/staging-publish.mjs';

const [packageDir, checkpointDir, ...extra]=process.argv.slice(2);
if (!packageDir || !checkpointDir || extra.length) throw new Error('Usage: node scripts/publish-preview.mjs <worker-package-directory> <downloaded-checkpoint-directory>');
try {
  const result=await publishPreview({packageDir,checkpointDir,accountId:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.GLOBALGOV_PREVIEW_TOKEN,commitSha:process.env.GITHUB_SHA});
  console.log(JSON.stringify(result,null,2));
} catch (error) {
  console.error(`Staging preview publication failed: ${error.message}`);
  process.exitCode=1;
}
