import { initializeApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, signInWithPopup, signOut, type User } from "firebase/auth";
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";

import firebaseConfig from "../../firebase-applet-config.json";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const current = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: current?.uid ?? null,
      email: current?.email ?? null,
      emailVerified: current?.emailVerified ?? null,
      isAnonymous: current?.isAnonymous ?? null,
      tenantId: current?.tenantId ?? null,
      providerInfo:
        current?.providerData.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

void testConnection();

export type UserProfileDoc = {
  uid: string;
  displayName: string;
  email: string;
  photoUrl?: string;
};

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

function cleanDisplayName(raw: string | null | undefined, email: string | null | undefined): string {
  const fallback = email ? email.split("@")[0] ?? "Scorer" : "Scorer";
  const trimmed = (raw ?? fallback).trim();
  return (trimmed || "Scorer").slice(0, 60);
}

export async function ensureUserProfile(user: User): Promise<UserProfileDoc> {
  const email = (user.email ?? "").trim().slice(0, 160);
  const displayName = cleanDisplayName(user.displayName, email);
  const photoUrl = (user.photoURL ?? "").trim().slice(0, 512);
  const path = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);

  if (!email) {
    return {
      uid: user.uid,
      displayName,
      email: "",
      ...(photoUrl ? { photoUrl } : {}),
    };
  }

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const storedName =
        typeof data["displayName"] === "string" && data["displayName"].trim()
          ? data["displayName"].trim().slice(0, 60)
          : displayName;
      const storedPhoto =
        typeof data["photoUrl"] === "string" && data["photoUrl"].trim()
          ? data["photoUrl"].trim().slice(0, 512)
          : photoUrl;
      return {
        uid: user.uid,
        displayName: storedName,
        email,
        ...(storedPhoto ? { photoUrl: storedPhoto } : {}),
      };
    }

    if (user.emailVerified) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        ...(photoUrl ? { photoUrl } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      uid: user.uid,
      displayName,
      email,
      ...(photoUrl ? { photoUrl } : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserDisplayName(user: User, nextName: string): Promise<string> {
  const cleaned = cleanDisplayName(nextName, user.email);
  const path = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, "users", user.uid), {
      displayName: cleaned,
      updatedAt: serverTimestamp(),
    });
    return cleaned;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
