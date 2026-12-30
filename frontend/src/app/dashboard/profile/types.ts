/** Value and label for each type of work. Values match WorkFamily in backend/app/schemas/profile.py. */
export const WORK_FAMILIES = [
    ['software', 'Software engineering'],
    ['data', 'Data engineering'],
    ['project_management', 'Project and program management'],
    ['construction_management', 'Construction management'],
    ['supply_chain', 'Supply chain'],
] as const;
export type WorkFamily = (typeof WORK_FAMILIES)[number][0];

export interface JobPreferences {
    roles: string[];
    locations: string[];
    salaryRange: string;
    market: '' | 'US' | 'IN';
    family: '' | WorkFamily;
    jobDescription: string;
    seniority: string;
    /** One priority per line, as typed. */
    priorities: string;
}

export interface ResumeVersion {
    id: string;
    fileName: string;
    uploadDate: string;
    isActive: boolean;
}

export interface UserStats {
    applications: number;
    experiences: number;
}

export interface ProfileData {
    user: {
        name: string;
        email: string;
        location: string;
        title: string;
    };
    stats: UserStats;
    resumes: ResumeVersion[];
    preferences: JobPreferences;
    /** @deprecated kept for API shape compat; not displayed in UI */
    referralBlueprint?: string;
}
