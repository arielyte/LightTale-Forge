export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
}

export interface ProjectInput {
  title: string;
  description: string;
}

export interface Project extends ProjectInput {
  id: string;
}

export const limits = {
  displayName: 80,
  email: 254,
  passwordMin: 12,
  passwordBytes: 72,
  title: 120,
  description: 2000,
};

export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
