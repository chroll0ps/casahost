import { IUserRepository } from "@/lib/repositories/interfaces";
import { User } from "@/types/domain";
import { MOCK_USERS } from "@/mocks/data/mock-db";

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

export class MockUserRepository implements IUserRepository {
  async getCurrentUser(): Promise<User> {
    await delay(200);
    return MOCK_USERS[0];
  }

  async getUserById(id: string): Promise<User> {
    await delay(200);
    const user = MOCK_USERS.find(u => u.id === id);
    if (!user) throw new Error("User not found");
    return user;
  }
}
