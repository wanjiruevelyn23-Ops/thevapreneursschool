/** One illustration per course, shown in the student portal and on the syllabus page. */
import socialMedia from "@/assets/course-social-media-management.webp.asset.json";
import adminVa from "@/assets/course-admin-virtual-assistance.webp.asset.json";
import projectManagement from "@/assets/course-project-management.webp.asset.json";
import aiAutomation from "@/assets/course-ai-and-automation.webp.asset.json";
import imposter from "@/assets/course-imposter-syndrome.webp.asset.json";
import dilemma from "@/assets/course-dilemma-assessment.webp.asset.json";
import finance from "@/assets/course-finance-management.webp.asset.json";
import learningPath from "@/assets/learning-path.webp.asset.json";
import { assetUrl } from "@/lib/asset-url";

const COVERS: Record<string, string> = {
  "social-media-management": assetUrl(socialMedia),
  "admin-virtual-assistance": assetUrl(adminVa),
  "project-management": assetUrl(projectManagement),
  "ai-and-automation": assetUrl(aiAutomation),
  "imposter-syndrome": assetUrl(imposter),
  "dilemma-assessment": assetUrl(dilemma),
  "finance-management": assetUrl(finance),
  accelerator: assetUrl(learningPath),
};

export const courseCover = (slug: string): string | undefined => COVERS[slug];
