-- Run after the schema and policy files. Safe to re-run.
insert into public.hiring_projects (id,title,department,location,job_type,required_skills,required_experience_years,required_education,description,status) values
('11111111-1111-4111-8111-111111111111','Senior Frontend Engineer','Engineering','Remote','Full-time',array['React','TypeScript','System Design'],6,'Bachelor''s Degree','Build and scale recruiter workflows.','Active'),
('11111111-1111-4111-8111-111111111112','Product Marketing Manager','Marketing','New York','Full-time',array['Go-to-market','Analytics','Leadership'],5,'Bachelor''s Degree','Own positioning and launch planning.','Active'),
('11111111-1111-4111-8111-111111111113','UX/UI Designer','Design','London','Full-time',array['Figma','Design Systems','User Research'],4,'Bachelor''s Degree','Design the hiring platform experience.','Active') on conflict (id) do nothing;

insert into public.candidates (id,full_name,email,phone,linkedin_url,location,fingerprint) values
('22222222-2222-4222-8222-222222222222','Elena Rostova','elena@example.com','+1 555 0101','https://linkedin.com/in/elena','Remote','demo-elena'),
('22222222-2222-4222-8222-222222222223','Marcus Johnson','marcus@example.com','+1 555 0102','https://linkedin.com/in/marcus','Austin','demo-marcus'),
('22222222-2222-4222-8222-222222222224','David Chen','david@example.com','+1 555 0103','https://linkedin.com/in/david','Singapore','demo-david') on conflict (id) do nothing;

insert into public.cv_evaluations (id,candidate_id,hiring_project_id,source_platform,parsed_name,parsed_email,parsed_phone,parsed_location,parsed_skills,parsed_experience_years,parsed_education,parsed_companies,parsed_projects,parsed_summary,skills_match_score,experience_score,education_score,additional_score,total_score,status,shortlisted,shortlist_reason,screened_at) values
('33333333-3333-4333-8333-333333333331','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','LinkedIn','Elena Rostova','elena@example.com','+1 555 0101','Remote',array['React','TypeScript','Testing'],7,'Master''s Degree',array['TechCorp','Northwind'],array['Design system rollout'],'Senior frontend engineer.',91,88,82,10,92,'Shortlisted',true,'Excellent frontend depth.',now()),
('33333333-3333-4333-8333-333333333332','22222222-2222-4222-8222-222222222223','11111111-1111-4111-8111-111111111112','Indeed','Marcus Johnson','marcus@example.com','+1 555 0102','Austin',array['Go-to-market','Analytics'],5,'Bachelor''s Degree',array['Acme'],array['Product launch'],'Product marketing leader.',86,84,90,8,87,'Screened',false,null,now()),
('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222224','11111111-1111-4111-8111-111111111113','Website','David Chen','david@example.com','+1 555 0103','Singapore',array['Figma','Research'],5,'Bachelor''s Degree',array['Studio'],array['Design system'],'Product designer.',88,90,86,9,89,'New',false,null,null) on conflict (id) do nothing;

insert into public.job_posts (id,hiring_project_id,platform,external_job_id,post_url,posted_at,status) values
('55555555-5555-4555-8555-555555555551','11111111-1111-4111-8111-111111111111','LinkedIn','demo-fe-1','https://linkedin.com/jobs/view/demo-fe-1',now(),'Active'),
('55555555-5555-4555-8555-555555555552','11111111-1111-4111-8111-111111111112','Indeed','demo-pm-1','https://indeed.com/viewjob?jk=demo-pm-1',now(),'Active') on conflict (id) do nothing;

insert into public.cv_evaluation_criteria (id,name,description,status) values ('66666666-6666-4666-8666-666666666661','Engineering Screening','Core engineering screening criteria.','Active') on conflict (id) do nothing;
insert into public.cv_criteria_items (criteria_set_id,criterion_name,criterion_description,weight,criterion_type,expected_value) values
('66666666-6666-4666-8666-666666666661','React and TypeScript','Frontend implementation depth.',0.4,'skill','Strong production experience'),
('66666666-6666-4666-8666-666666666661','System design','Maintainable systems and trade-offs.',0.3,'custom','Can explain trade-offs'),
('66666666-6666-4666-8666-666666666661','Experience','Relevant years and ownership.',0.3,'experience','6+ years') on conflict do nothing;
insert into public.project_criteria_mapping (hiring_project_id,criteria_set_id) values ('11111111-1111-4111-8111-111111111111','66666666-6666-4666-8666-666666666661') on conflict do nothing;

insert into public.ai_interview_sets (id,hiring_project_id,name,description,duration_minutes,status) values ('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','Senior Frontend Engineer - AI Interview','Structured demo interview.',20,'Active') on conflict (id) do nothing;
insert into public.ai_interview_questions (id,interview_set_id,question_text,question_type,position,expected_signal) values
('77777777-7777-4777-8777-777777777771','44444444-4444-4444-8444-444444444444','Introduce yourself and summarize your relevant experience.','intro',1,'Relevance and communication'),
('77777777-7777-4777-8777-777777777772','44444444-4444-4444-8444-444444444444','Tell us about a React or TypeScript project you owned.','technical',2,'Technical depth'),
('77777777-7777-4777-8777-777777777773','44444444-4444-4444-8444-444444444444','Describe a difficult engineering trade-off you made.','behavioral',3,'Judgment and collaboration'),
('77777777-7777-4777-8777-777777777774','44444444-4444-4444-8444-444444444444','What would you focus on in your first 90 days?','closing',4,'Role fit') on conflict (id) do nothing;

insert into public.ai_interview_invites (id,token,candidate_id,hiring_project_id,cv_evaluation_id,interview_set_id,status,sent_at,started_at,completed_at) values ('88888888-8888-4888-8888-888888888881','demo-interview-token','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333331','44444444-4444-4444-8444-444444444444','Completed',now(),now(),now()) on conflict (id) do nothing;
insert into public.ai_interview_sessions (id,invite_id,candidate_id,hiring_project_id,status,transcript,overall_score,recommendation,started_at,completed_at) values ('99999999-9999-4999-8999-999999999991','88888888-8888-4888-8888-888888888881','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','Completed','AI: Welcome, Elena.\nCandidate: I have seven years of frontend experience.\nAI: Tell us about a React project you owned.\nCandidate: I led a design system rollout used by six product teams.',89,'Strong Hire',now(),now()) on conflict (id) do nothing;
insert into public.ai_interview_messages (id,session_id,role,content,sequence) values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','99999999-9999-4999-8999-999999999991','ai','Welcome, Elena. Please introduce yourself.',1),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','99999999-9999-4999-8999-999999999991','candidate','I have seven years of frontend experience.',2),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3','99999999-9999-4999-8999-999999999991','ai','Tell us about a React or TypeScript project you owned.',3),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4','99999999-9999-4999-8999-999999999991','candidate','I led a design system rollout used by six product teams.',4) on conflict (id) do nothing;
