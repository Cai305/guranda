import React, { useEffect } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAuth } from '../context/AuthContext';
import { View, ActivityIndicator, Image } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { COLORS } from '../theme';
import AuthNavigator from './AuthNavigator';
import BottomTabNavigator from './BottomTabNavigator';
import { miniAppScreens } from './miniAppScreens';
import { backToTabs } from './backToTabs';
import ProtectedChatRoom from '../screens/ProtectedChatRoom';
import PrivateChatsScreen from '../screens/PrivateChatsScreen';
import AddContactScreen from '../screens/AddContactScreen';
import CreateGroupScreen from '../screens/CreateGroupScreen';
import WalletDashboardScreen from '../screens/WalletDashboardScreen';
import WalletTransactionsScreen from '../screens/WalletTransactionsScreen';
import SendScreen from '../screens/SendScreen';
import DepositScreen from '../screens/DepositScreen';
import RequestMoneyScreen from '../screens/RequestMoneyScreen';
import PaymentRequestsScreen from '../screens/PaymentRequestsScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import AirPayScreen from '../screens/AirPayScreen';
import PayShapScreen from '../screens/PayShapScreen';
import PayShapLinkScreen from '../screens/PayShapLinkScreen';
import PayShapAirPayScreen from '../screens/PayShapAirPayScreen';
import CreatePostScreen from '../screens/CreatePostScreen';
import PostCommentsScreen from '../screens/PostCommentsScreen';
import ChallengeDetailScreen from '../screens/ChallengeDetailScreen';
import ChallengesFeedScreen from '../screens/ChallengesFeedScreen';
import SubmitChallengeEntryScreen from '../screens/SubmitChallengeEntryScreen';
import ChallengesLeaderboardScreen from '../screens/ChallengesLeaderboardScreen';
import SendRelationshipRequestScreen from '../screens/SendRelationshipRequestScreen';
import CouplesChallengesScreen from '../screens/CouplesChallengesScreen';
import CouplesHubScreen from '../screens/CouplesHubScreen';
import TruthOrDareScreen from '../screens/TruthOrDareScreen';
import SpinTheBottleScreen from '../screens/SpinTheBottleScreen';
import CouplesCardsScreen from '../screens/CouplesCardsScreen';
import SponsorChallengeScreen from '../screens/SponsorChallengeScreen';
import CreateCampaignScreen from '../screens/CreateCampaignScreen';
import MyCampaignsScreen from '../screens/MyCampaignsScreen';
import CampaignAnalyticsScreen from '../screens/CampaignAnalyticsScreen';
import CampaignDetailScreen from '../screens/CampaignDetailScreen';
import CommunityScreen from '../screens/CommunityScreen';
import CreateCommunityScreen from '../screens/CreateCommunityScreen';
import CommunityMembersScreen from '../screens/CommunityMembersScreen';
import EditCommunityScreen from '../screens/EditCommunityScreen';
import CreateChannelScreen from '../screens/CreateChannelScreen';
import CommunityVoiceScreen from '../screens/CommunityVoiceScreen';
import CommunityPostScreen from '../screens/CommunityPostScreen';
import InviteToCommunityScreen from '../screens/InviteToCommunityScreen';
import BrowseCommunitiesScreen from '../screens/BrowseCommunitiesScreen';
import UnderConstructionScreen from '../screens/UnderConstructionScreen';
import ExternalAppScreen from '../screens/hub/ExternalAppScreen';
import LiveScreen from '../screens/live/LiveScreen';
import LiveCategoriesScreen from '../screens/live/LiveCategoriesScreen';
import LiveCategoryScreen from '../screens/live/LiveCategoryScreen';
import PlatformHomeScreen from '../screens/platform/PlatformHomeScreen';
import PlatformCreateScreen from '../screens/platform/PlatformCreateScreen';
import PlatformManageScreen from '../screens/platform/PlatformManageScreen';
import PlatformPublicScreen from '../screens/platform/PlatformPublicScreen';
import SeriesHomeScreen from '../screens/series/SeriesHomeScreen';
import SeriesDetailScreen from '../screens/series/SeriesDetailScreen';
import SeriesEditScreen from '../screens/series/SeriesEditScreen';
import ModeratingScreen from '../screens/platform/ModeratingScreen';
import LiveViewerScreen from '../screens/live/LiveViewerScreen';
import GoLiveScreen from '../screens/live/GoLiveScreen';
import LiveHostScreen from '../screens/live/LiveHostScreen';
import LiveCreatorProfileScreen from '../screens/live/LiveCreatorProfileScreen';
import DashboardScreen from '../screens/profile/DashboardScreen';
import MyStokvelsScreen from '../screens/finance/MyStokvelsScreen';
import CreateStokvelScreen from '../screens/finance/CreateStokvelScreen';
import StokvelDetailScreen from '../screens/finance/StokvelDetailScreen';
import MyStoreScreen from '../screens/profile/eat/MyStoreScreen';
import AddEditStoreScreen from '../screens/profile/eat/AddEditStoreScreen';
import AddEditProductScreen from '../screens/profile/eat/AddEditProductScreen';
import StoreOrdersScreen from '../screens/profile/eat/StoreOrdersScreen';
import DiscoverScreen from '../screens/discover/DiscoverScreen';
import VideoPlayerScreen from '../screens/discover/VideoPlayerScreen';
import ImmersiveFeedScreen from '../screens/discover/ImmersiveFeedScreen';
import VideoUploadScreen from '../screens/discover/VideoUploadScreen';
import SongPickerScreen from '../screens/SongPickerScreen';
import SoundScreen from '../screens/SoundScreen';
import CreateLipSyncScreen from '../screens/CreateLipSyncScreen';
import PerformanceRecordScreen from '../screens/PerformanceRecordScreen';
import PerformanceOffsetEditScreen from '../screens/PerformanceOffsetEditScreen';
import PerformancePreviewScreen from '../screens/PerformancePreviewScreen';
import PerformanceDraftsScreen from '../screens/PerformanceDraftsScreen';
import CreateHubScreen from '../screens/CreateHubScreen';
import MultiClipCaptureScreen from '../screens/MultiClipCaptureScreen';
import VideoEditorScreen from '../screens/VideoEditorScreen';
import RenderStatusScreen from '../screens/RenderStatusScreen';
import TemplatesScreen from '../screens/TemplatesScreen';
import WatchLaterScreen from '../screens/discover/WatchLaterScreen';
import PlaylistsScreen from '../screens/discover/PlaylistsScreen';
import PlaylistDetailScreen from '../screens/discover/PlaylistDetailScreen';
import InterestPickerScreen from '../screens/discover/InterestPickerScreen';
import AiSetupScreen from '../screens/ai/AiSetupScreen';
import AiAccessScreen from '../screens/ai/AiAccessScreen';
import AiMemoryScreen from '../screens/ai/AiMemoryScreen';
import AiChatScreen from '../screens/ai/AiChatScreen';
import AiTourScreen from '../screens/ai/AiTourScreen';
import McpApprovalsScreen from '../screens/ai/McpApprovalsScreen';
import CompanionChatScreen from '../screens/ai/CompanionChatScreen';
import CallScreen from '../screens/calls/CallScreen';
import GroupCallScreen from '../screens/calls/GroupCallScreen';
import CallLogScreen from '../screens/calls/CallLogScreen';
import MoonBaseScreen from '../screens/moonbase/MoonBaseScreen';
import MoonRoomScreen from '../screens/moonbase/MoonRoomScreen';
import MoonAvatarScreen from '../screens/moonbase/MoonAvatarScreen';
import PropertyHomeScreen from '../screens/property/PropertyHomeScreen';
import PropertyFormScreen from '../screens/property/PropertyFormScreen';
import VerifyAccountScreen from '../screens/VerifyAccountScreen';
import PropertyDetailScreen from '../screens/property/PropertyDetailScreen';
import MyPropertiesScreen from '../screens/property/MyPropertiesScreen';
import MyRentalsScreen from '../screens/property/MyRentalsScreen';
import LeaseScreen from '../screens/property/LeaseScreen';
import CreateStoryScreen from '../screens/CreateStoryScreen';
import StoryViewerScreen from '../screens/StoryViewerScreen';
import StatusViewersScreen from '../screens/StatusViewersScreen';
import MediaEditorScreen from '../screens/editor/MediaEditorScreen';
import PosterCreatorScreen from '../screens/editor/PosterCreatorScreen';
import CreatePollScreen from '../screens/voting/CreatePollScreen';
import PollScreen from '../screens/voting/PollScreen';
import PosterResultScreen from '../screens/editor/PosterResultScreen';
import GurandaShotScreen from '../screens/chat/GurandaShotScreen';
import MarketplaceHomeScreen from '../screens/marketplace/MarketplaceHomeScreen';
import MarketplaceFormScreen from '../screens/marketplace/MarketplaceFormScreen';
import MarketplaceDetailScreen from '../screens/marketplace/MarketplaceDetailScreen';
import UsernameMarketHomeScreen from '../screens/usernames/UsernameMarketHomeScreen';
import UsernameFormScreen from '../screens/usernames/UsernameFormScreen';
import UsernameDetailScreen from '../screens/usernames/UsernameDetailScreen';
import MyUsernamesScreen from '../screens/usernames/MyUsernamesScreen';
import MyListingsScreen from '../screens/marketplace/MyListingsScreen';
import MyBidsScreen from '../screens/marketplace/MyBidsScreen';
import InvoiceScreen from '../screens/marketplace/InvoiceScreen';
import MyShoppingStoreScreen from '../screens/profile/shopping/MyShoppingStoreScreen';
import AddEditShoppingStoreScreen from '../screens/profile/shopping/AddEditShoppingStoreScreen';
import AddEditShoppingProductScreen from '../screens/profile/shopping/AddEditShoppingProductScreen';
import ShoppingStoreOrdersScreen from '../screens/profile/shopping/ShoppingStoreOrdersScreen';
import MyTravelListingsScreen from '../screens/profile/travel/MyTravelListingsScreen';
import AddEditTravelStayScreen from '../screens/profile/travel/AddEditTravelStayScreen';
import AddEditTravelCarScreen from '../screens/profile/travel/AddEditTravelCarScreen';
import MyCarWashesScreen from '../screens/carwash/MyCarWashesScreen';
import ManageCarWashScreen from '../screens/carwash/ManageCarWashScreen';
import ManageCarWashBookingsScreen from '../screens/carwash/ManageCarWashBookingsScreen';
import MyCompanyScreen from '../screens/profile/work/MyCompanyScreen';
import AddEditWorkCompanyScreen from '../screens/profile/work/AddEditWorkCompanyScreen';
import AddEditWorkJobScreen from '../screens/profile/work/AddEditWorkJobScreen';
import WorkJobApplicantsScreen from '../screens/profile/work/WorkJobApplicantsScreen';
import MyGigsScreen from '../screens/profile/work/MyGigsScreen';
import AddEditWorkGigScreen from '../screens/profile/work/AddEditWorkGigScreen';
import MyFreelanceWorkScreen from '../screens/profile/work/MyFreelanceWorkScreen';
import MyPractitionerScreen from '../screens/profile/health/MyPractitionerScreen';
import AddEditHealthPractitionerScreen from '../screens/profile/health/AddEditHealthPractitionerScreen';
import MySalonScreen from '../screens/profile/hair/MySalonScreen';
import AddEditSalonScreen from '../screens/profile/hair/AddEditSalonScreen';
import AddEditSalonServiceScreen from '../screens/profile/hair/AddEditSalonServiceScreen';
import AddEditSalonProductScreen from '../screens/profile/hair/AddEditSalonProductScreen';
import MyPharmacyScreen from '../screens/profile/health/MyPharmacyScreen';
import AddEditHealthPharmacyScreen from '../screens/profile/health/AddEditHealthPharmacyScreen';
import AddEditHealthProductScreen from '../screens/profile/health/AddEditHealthProductScreen';
import HealthPharmacyOrdersScreen from '../screens/profile/health/HealthPharmacyOrdersScreen';
import AddWellnessPostScreen from '../screens/profile/health/AddWellnessPostScreen';
import MyCoursesScreen from '../screens/profile/learning/MyCoursesScreen';
import AddEditCourseScreen from '../screens/profile/learning/AddEditCourseScreen';
import CourseLessonsScreen from '../screens/profile/learning/CourseLessonsScreen';
import AddLessonScreen from '../screens/profile/learning/AddLessonScreen';
import MyTutorProfileScreen from '../screens/profile/learning/MyTutorProfileScreen';
import TutorSessionsScreen from '../screens/profile/learning/TutorSessionsScreen';
import AddCommunityScreen from '../screens/profile/learning/AddCommunityScreen';
import EditProfileScreen from '../screens/profile/EditProfileScreen';
import SecurityPrivacyScreen from '../screens/profile/SecurityPrivacyScreen';
import ConnectedAppsScreen from '../screens/profile/ConnectedAppsScreen';
import NotificationsSettingsScreen from '../screens/profile/NotificationsSettingsScreen';
import AppearanceScreen from '../screens/profile/AppearanceScreen';
import LanguageScreen from '../screens/profile/LanguageScreen';
import HelpSupportScreen from '../screens/profile/HelpSupportScreen';
import ContentEarningsScreen from '../screens/ContentEarningsScreen';
import MyGrowthScreen from '../screens/MyGrowthScreen';
import MyHairBookingsScreen from '../screens/MyHairBookingsScreen';
import HairHomeScreen from '../screens/hub/hair/HairHomeScreen';
import HairdresserProfileScreen from '../screens/hub/hair/HairdresserProfileScreen';
import HairServiceScreen from '../screens/hub/hair/HairServiceScreen';
import HairBookingScreen from '../screens/hub/hair/HairBookingScreen';
import UserProfileScreen from '../screens/UserProfileScreen';
import BusinessCardScreen from '../screens/profile/BusinessCardScreen';
import AchievementsScreen from '../screens/AchievementsScreen';
import UserPostsScreen from '../screens/UserPostsScreen';
import FeatureBuilderScreen from '../screens/features/FeatureBuilderScreen';
import FeatureWorkshopScreen from '../screens/features/FeatureWorkshopScreen';
import FeatureMarketplaceScreen from '../screens/features/FeatureMarketplaceScreen';
import FeatureDetailScreen from '../screens/features/FeatureDetailScreen';
import BlueprintMarketplaceScreen from '../screens/features/BlueprintMarketplaceScreen';
import BlueprintDetailScreen from '../screens/features/BlueprintDetailScreen';
import MyFranchisesScreen from '../screens/franchises/MyFranchisesScreen';
import CreateFranchiseScreen from '../screens/franchises/CreateFranchiseScreen';
import FranchiseStaffScreen from '../screens/franchises/FranchiseStaffScreen';

const Stack = createNativeStackNavigator();

export default function RootNavigator() {
  const { isAuthenticated, isReady } = useAuth();

  useEffect(() => {
    if (isReady) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [isReady]);

  if (!isReady) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.background }}>
        <Image
          source={require('../../assets/guranda-logo.png')}
          style={{ width: 140, height: 140, marginBottom: 24 }}
          resizeMode="contain"
        />
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }} UNSTABLE_router={backToTabs}>
      {!isAuthenticated ? (
        <Stack.Screen name="Auth" component={AuthNavigator} />
      ) : (
        <>
          <Stack.Screen name="Main" component={BottomTabNavigator} />
          {miniAppScreens(Stack)}
          {/* Also in the Chat and Home tabs. Opened from anywhere else they go
              on top of the current screen, so Back returns to it. */}
          <Stack.Screen name="ChatRoom" component={ProtectedChatRoom} />
          <Stack.Screen name="PrivateChats" component={PrivateChatsScreen} />
          <Stack.Screen name="AddContact" component={AddContactScreen} />
          <Stack.Screen name="CreateGroup" component={CreateGroupScreen} />
          <Stack.Screen name="WalletHome" component={WalletDashboardScreen} />
          <Stack.Screen name="WalletTransactions" component={WalletTransactionsScreen} />
          <Stack.Screen name="Send" component={SendScreen} />
          <Stack.Screen name="Deposit" component={DepositScreen} />
          <Stack.Screen name="RequestMoney" component={RequestMoneyScreen} />
          <Stack.Screen name="AirPay" component={AirPayScreen} />
          <Stack.Screen name="PayShap" component={PayShapScreen} />
          <Stack.Screen name="PayShapLink" component={PayShapLinkScreen} />
          <Stack.Screen name="PayShapAirPay" component={PayShapAirPayScreen} />
          <Stack.Screen name="PaymentRequests" component={PaymentRequestsScreen} />
          <Stack.Screen name="Notifications" component={NotificationsScreen} />
          <Stack.Screen name="CreatePost" component={CreatePostScreen} />
          <Stack.Screen name="PostComments" component={PostCommentsScreen} />
          <Stack.Screen name="ChallengeDetail" component={ChallengeDetailScreen} />
          <Stack.Screen name="ChallengesFeed" component={ChallengesFeedScreen} />
          <Stack.Screen name="SubmitChallengeEntry" component={SubmitChallengeEntryScreen} />
          <Stack.Screen name="ChallengesLeaderboard" component={ChallengesLeaderboardScreen} />
          <Stack.Screen name="SendRelationshipRequest" component={SendRelationshipRequestScreen} />
          <Stack.Screen name="CouplesChallenges" component={CouplesChallengesScreen} />
          <Stack.Screen name="CouplesHub" component={CouplesHubScreen} />
          <Stack.Screen name="TruthOrDare" component={TruthOrDareScreen} />
          <Stack.Screen name="SpinTheBottle" component={SpinTheBottleScreen} />
          <Stack.Screen name="CouplesCards" component={CouplesCardsScreen} />
          <Stack.Screen name="SponsorChallenge" component={SponsorChallengeScreen} />
          <Stack.Screen name="CreateCampaign" component={CreateCampaignScreen} />
          <Stack.Screen name="MyCampaigns" component={MyCampaignsScreen} />
          <Stack.Screen name="CampaignAnalytics" component={CampaignAnalyticsScreen} />
          <Stack.Screen name="CampaignDetail" component={CampaignDetailScreen} />
          <Stack.Screen name="Community" component={CommunityScreen} />
          <Stack.Screen name="CreateCommunity" component={CreateCommunityScreen} />
          <Stack.Screen name="CommunityMembers" component={CommunityMembersScreen} />
          <Stack.Screen name="EditCommunity" component={EditCommunityScreen} />
          <Stack.Screen name="CreateChannel" component={CreateChannelScreen} />
          <Stack.Screen name="CommunityVoice" component={CommunityVoiceScreen} />
          <Stack.Screen name="CommunityPost" component={CommunityPostScreen} />
          <Stack.Screen name="InviteToCommunity" component={InviteToCommunityScreen} />
          <Stack.Screen name="BrowseCommunities" component={BrowseCommunitiesScreen} />
          <Stack.Screen name="UnderConstruction" component={UnderConstructionScreen} />
          <Stack.Screen name="ExternalApp" component={ExternalAppScreen} />
          <Stack.Screen name="Live" component={LiveScreen} />
          <Stack.Screen name="LiveCategories" component={LiveCategoriesScreen} />
          <Stack.Screen name="LiveCategory" component={LiveCategoryScreen} />
          <Stack.Screen name="LiveViewer" component={LiveViewerScreen} />
          <Stack.Screen name="GoLive" component={GoLiveScreen} />
          <Stack.Screen name="LiveHost" component={LiveHostScreen} />
          <Stack.Screen name="PlatformHome" component={PlatformHomeScreen} />
          <Stack.Screen name="PlatformCreate" component={PlatformCreateScreen} />
          <Stack.Screen name="PlatformManage" component={PlatformManageScreen} />
          <Stack.Screen name="PlatformPublic" component={PlatformPublicScreen} />
          <Stack.Screen name="SeriesHome" component={SeriesHomeScreen} />
          <Stack.Screen name="SeriesDetail" component={SeriesDetailScreen} />
          <Stack.Screen name="SeriesEdit" component={SeriesEditScreen} />
          <Stack.Screen name="Moderating" component={ModeratingScreen} />
          <Stack.Screen name="LiveCreatorProfile" component={LiveCreatorProfileScreen} />
          <Stack.Screen name="Dashboard" component={DashboardScreen} />
          <Stack.Screen name="MyStokvels" component={MyStokvelsScreen} />
          <Stack.Screen name="CreateStokvel" component={CreateStokvelScreen} />
          <Stack.Screen name="StokvelDetail" component={StokvelDetailScreen} />
          <Stack.Screen name="MyStore" component={MyStoreScreen} />
          <Stack.Screen name="AddEditStore" component={AddEditStoreScreen} />
          <Stack.Screen name="AddEditProduct" component={AddEditProductScreen} />
          <Stack.Screen name="StoreOrders" component={StoreOrdersScreen} />
          <Stack.Screen name="Discovery" component={DiscoverScreen} />
          <Stack.Screen name="VideoPlayer" component={VideoPlayerScreen} />
          <Stack.Screen name="ImmersiveFeed" component={ImmersiveFeedScreen} />
          <Stack.Screen name="VideoUpload" component={VideoUploadScreen} />
          <Stack.Screen name="SongPicker" component={SongPickerScreen} />
          <Stack.Screen name="Sound" component={SoundScreen} />
          <Stack.Screen name="CreateLipSync" component={CreateLipSyncScreen} />
          <Stack.Screen name="PerformanceRecord" component={PerformanceRecordScreen} />
          <Stack.Screen name="PerformanceOffsetEdit" component={PerformanceOffsetEditScreen} />
          <Stack.Screen name="PerformancePreview" component={PerformancePreviewScreen} />
          <Stack.Screen name="PerformanceDrafts" component={PerformanceDraftsScreen} />
          <Stack.Screen name="CreateHub" component={CreateHubScreen} />
          <Stack.Screen name="MultiClipCapture" component={MultiClipCaptureScreen} />
          <Stack.Screen name="VideoEditor" component={VideoEditorScreen} />
          <Stack.Screen name="RenderStatus" component={RenderStatusScreen} />
          <Stack.Screen name="Templates" component={TemplatesScreen} />
          <Stack.Screen name="WatchLater" component={WatchLaterScreen} />
          <Stack.Screen name="MyPlaylists" component={PlaylistsScreen} />
          <Stack.Screen name="PlaylistDetail" component={PlaylistDetailScreen} />
          <Stack.Screen name="InterestPicker" component={InterestPickerScreen} />
          <Stack.Screen name="AiSetup" component={AiSetupScreen} />
          <Stack.Screen name="AiAccess" component={AiAccessScreen} />
          <Stack.Screen name="AiMemory" component={AiMemoryScreen} />
          <Stack.Screen name="AiChat" component={AiChatScreen} />
          <Stack.Screen name="AiTour" component={AiTourScreen} />
          <Stack.Screen name="McpApprovals" component={McpApprovalsScreen} />
          <Stack.Screen name="CompanionChat" component={CompanionChatScreen} />
          <Stack.Screen name="CallScreen" component={CallScreen} options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="GroupCallScreen" component={GroupCallScreen} options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="CallLog" component={CallLogScreen} />
          <Stack.Screen name="MoonBase" component={MoonBaseScreen} />
          <Stack.Screen name="MoonRoom" component={MoonRoomScreen} />
          <Stack.Screen name="MoonAvatar" component={MoonAvatarScreen} />
          <Stack.Screen name="PropertyHome" component={PropertyHomeScreen} />
          <Stack.Screen name="PropertyForm" component={PropertyFormScreen} />
          <Stack.Screen name="PropertyDetail" component={PropertyDetailScreen} />
          <Stack.Screen name="MyProperties" component={MyPropertiesScreen} />
          <Stack.Screen name="MyRentals" component={MyRentalsScreen} />
          <Stack.Screen name="Lease" component={LeaseScreen} />
          <Stack.Screen name="VerifyAccount" component={VerifyAccountScreen} />
          <Stack.Screen name="MarketplaceHome" component={MarketplaceHomeScreen} />
          <Stack.Screen name="MarketplaceForm" component={MarketplaceFormScreen} />
          <Stack.Screen name="MarketplaceDetail" component={MarketplaceDetailScreen} />
          <Stack.Screen name="MyListings" component={MyListingsScreen} />
          <Stack.Screen name="MyBids" component={MyBidsScreen} />
          <Stack.Screen name="UsernameMarketHome" component={UsernameMarketHomeScreen} />
          <Stack.Screen name="UsernameForm" component={UsernameFormScreen} />
          <Stack.Screen name="UsernameDetail" component={UsernameDetailScreen} />
          <Stack.Screen name="MyUsernames" component={MyUsernamesScreen} />
          <Stack.Screen name="Invoice" component={InvoiceScreen} />
          <Stack.Screen name="MyShoppingStore" component={MyShoppingStoreScreen} />
          <Stack.Screen name="AddEditShoppingStore" component={AddEditShoppingStoreScreen} />
          <Stack.Screen name="AddEditShoppingProduct" component={AddEditShoppingProductScreen} />
          <Stack.Screen name="ShoppingStoreOrders" component={ShoppingStoreOrdersScreen} />
          <Stack.Screen name="MyTravelListings" component={MyTravelListingsScreen} />
          <Stack.Screen name="AddEditTravelStay" component={AddEditTravelStayScreen} />
          <Stack.Screen name="AddEditTravelCar" component={AddEditTravelCarScreen} />
          <Stack.Screen name="MyCarWashes" component={MyCarWashesScreen} />
          <Stack.Screen name="ManageCarWash" component={ManageCarWashScreen} />
          <Stack.Screen name="ManageCarWashBookings" component={ManageCarWashBookingsScreen} />
          <Stack.Screen name="MyCompany" component={MyCompanyScreen} />
          <Stack.Screen name="AddEditWorkCompany" component={AddEditWorkCompanyScreen} />
          <Stack.Screen name="AddEditWorkJob" component={AddEditWorkJobScreen} />
          <Stack.Screen name="WorkJobApplicants" component={WorkJobApplicantsScreen} />
          <Stack.Screen name="MyGigs" component={MyGigsScreen} />
          <Stack.Screen name="AddEditWorkGig" component={AddEditWorkGigScreen} />
          <Stack.Screen name="MyFreelanceWork" component={MyFreelanceWorkScreen} />
          <Stack.Screen name="MyPractitioner" component={MyPractitionerScreen} />
          <Stack.Screen name="AddEditHealthPractitioner" component={AddEditHealthPractitionerScreen} />
          <Stack.Screen name="MySalon" component={MySalonScreen} />
          <Stack.Screen name="AddEditSalon" component={AddEditSalonScreen} />
          <Stack.Screen name="AddEditSalonService" component={AddEditSalonServiceScreen} />
          <Stack.Screen name="AddEditSalonProduct" component={AddEditSalonProductScreen} />
          <Stack.Screen name="MyPharmacy" component={MyPharmacyScreen} />
          <Stack.Screen name="AddEditHealthPharmacy" component={AddEditHealthPharmacyScreen} />
          <Stack.Screen name="AddEditHealthProduct" component={AddEditHealthProductScreen} />
          <Stack.Screen name="HealthPharmacyOrders" component={HealthPharmacyOrdersScreen} />
          <Stack.Screen name="AddWellnessPost" component={AddWellnessPostScreen} />
          <Stack.Screen name="MyCourses" component={MyCoursesScreen} />
          <Stack.Screen name="AddEditCourse" component={AddEditCourseScreen} />
          <Stack.Screen name="CourseLessons" component={CourseLessonsScreen} />
          <Stack.Screen name="AddLesson" component={AddLessonScreen} />
          <Stack.Screen name="MyTutorProfile" component={MyTutorProfileScreen} />
          <Stack.Screen name="TutorSessions" component={TutorSessionsScreen} />
          <Stack.Screen name="AddCommunity" component={AddCommunityScreen} />
          <Stack.Screen name="EditProfile" component={EditProfileScreen} />
          <Stack.Screen name="SecurityPrivacy" component={SecurityPrivacyScreen} />
          <Stack.Screen name="ConnectedApps" component={ConnectedAppsScreen} />
          <Stack.Screen name="NotificationsSettings" component={NotificationsSettingsScreen} />
          <Stack.Screen name="Appearance" component={AppearanceScreen} />
          <Stack.Screen name="Language" component={LanguageScreen} />
          <Stack.Screen name="HelpSupport" component={HelpSupportScreen} />
          <Stack.Screen name="ContentEarnings" component={ContentEarningsScreen} />
          <Stack.Screen name="MyGrowth" component={MyGrowthScreen} />
          <Stack.Screen name="MyHairBookings" component={MyHairBookingsScreen} />
          <Stack.Screen name="CreateStory" component={CreateStoryScreen} />
          <Stack.Screen name="StoryViewer" component={StoryViewerScreen} options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="StatusViewers" component={StatusViewersScreen} />
          <Stack.Screen name="MediaEditor" component={MediaEditorScreen} options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="CreatePoll" component={CreatePollScreen} />
          <Stack.Screen name="PollDetail" component={PollScreen} />
          <Stack.Screen name="PosterCreator" component={PosterCreatorScreen} options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="PosterResult" component={PosterResultScreen} options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="GurandaShot" component={GurandaShotScreen} />
          <Stack.Screen name="HairHome" component={HairHomeScreen} />
          <Stack.Screen name="HairdresserProfile" component={HairdresserProfileScreen} />
          <Stack.Screen name="HairService" component={HairServiceScreen} />
          <Stack.Screen name="HairBooking" component={HairBookingScreen} />
          <Stack.Screen name="UserProfile" component={UserProfileScreen} />
          <Stack.Screen name="BusinessCard" component={BusinessCardScreen} />
          <Stack.Screen name="UserPosts" component={UserPostsScreen} />
          <Stack.Screen name="Achievements" component={AchievementsScreen} />
          <Stack.Screen name="FeatureBuilder" component={FeatureBuilderScreen} />
          <Stack.Screen name="FeatureWorkshop" component={FeatureWorkshopScreen} />
          <Stack.Screen name="FeatureMarketplace" component={FeatureMarketplaceScreen} />
          <Stack.Screen name="FeatureDetail" component={FeatureDetailScreen} />
          <Stack.Screen name="BlueprintMarketplace" component={BlueprintMarketplaceScreen} />
          <Stack.Screen name="BlueprintDetail" component={BlueprintDetailScreen} />
          <Stack.Screen name="MyFranchises" component={MyFranchisesScreen} />
          <Stack.Screen name="CreateFranchise" component={CreateFranchiseScreen} />
          <Stack.Screen name="FranchiseStaff" component={FranchiseStaffScreen} />
        </>
      )}
    </Stack.Navigator>
  );
}
