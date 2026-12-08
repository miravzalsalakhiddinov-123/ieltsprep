-- Free preview lessons per course (NULL = the Free Trial default). Task 1 book opens 3.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'courses' AND column_name = 'free_lessons') THEN
    ALTER TABLE courses ADD COLUMN free_lessons INTEGER;
    UPDATE courses SET free_lessons = 3 WHERE slug = 'ielts-task1-ru' OR title ILIKE 'TASK 1%';
  END IF;
END $$;
