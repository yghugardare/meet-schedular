/*
  Warnings:

  - You are about to drop the `OAuthToken` table. If the table is not empty, all the data it contains will be lost.
  - Made the column `googleId` on table `User` required. This step will fail if there are existing NULL values in that column.
  - Made the column `name` on table `User` required. This step will fail if there are existing NULL values in that column.

*/
-- DropForeignKey
ALTER TABLE "public"."OAuthToken" DROP CONSTRAINT "OAuthToken_userId_fkey";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "refreshToken" TEXT,
ALTER COLUMN "googleId" SET NOT NULL,
ALTER COLUMN "name" SET NOT NULL;

-- DropTable
DROP TABLE "public"."OAuthToken";
