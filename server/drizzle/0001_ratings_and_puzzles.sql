CREATE TABLE "puzzle_attempts" (
	"user_id" uuid NOT NULL,
	"puzzle_id" varchar(16) NOT NULL,
	"solved" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "puzzle_attempts_user_id_puzzle_id_pk" PRIMARY KEY("user_id","puzzle_id")
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "rating" SET DATA TYPE double precision;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "rating" SET DEFAULT 1500;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "rated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "white_rating" integer;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "black_rating" integer;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "white_rating_diff" integer;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "black_rating_diff" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "rating_rd" double precision DEFAULT 350 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "rating_vol" double precision DEFAULT 0.06 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "puzzle_rating" double precision DEFAULT 1500 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "puzzle_rd" double precision DEFAULT 350 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "puzzle_vol" double precision DEFAULT 0.06 NOT NULL;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD CONSTRAINT "puzzle_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Everyone now starts at the Glicko-2 default of 1500.
UPDATE "users" SET "rating" = 1500 WHERE "rating" = 1200;