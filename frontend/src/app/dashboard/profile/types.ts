export interface JobPreferences {
    roles: string[];
    locations: string[];
    salaryRange: string;
    market: '' | 'US' | 'IN';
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
